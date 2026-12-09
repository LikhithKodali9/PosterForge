package dev.posterforge.renderer;

import com.fasterxml.jackson.databind.JsonNode;

import java.awt.AlphaComposite;
import java.awt.BasicStroke;
import java.awt.Color;
import java.awt.Font;
import java.awt.Graphics2D;
import java.awt.MultipleGradientPaint;
import java.awt.LinearGradientPaint;
import java.awt.Paint;
import java.awt.RadialGradientPaint;
import java.awt.RenderingHints;
import java.awt.Shape;
import java.awt.font.FontRenderContext;
import java.awt.font.LineMetrics;
import java.awt.font.TextLayout;
import java.awt.geom.AffineTransform;
import java.awt.geom.Ellipse2D;
import java.awt.geom.Path2D;
import java.awt.geom.Point2D;
import java.awt.geom.Rectangle2D;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.imageio.ImageIO;

/**
 * Draws a PosterForge document (JSON) into a BufferedImage using Java2D.
 *
 * It follows the same rules as frontend/js/core/render.js:
 *  - layers are drawn in order (last = on top)
 *  - x, y, w, h describe the box BEFORE rotation; rotation is around the centre
 *  - a "paint" is a colour string or a linear / radial gradient object
 */
public class PosterRenderer {
    /** Hard limit so a huge request can't exhaust server memory. */
    public static final int MAX_PIXELS = 4096 * 4096;

    private final Map<String, BufferedImage> imageCache = new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, BufferedImage> e) {
            return size() > 32; // small LRU cache for embedded images
        }
    };

    /** Render at `scale` (1 = poster size in pixels). */
    public BufferedImage render(JsonNode doc, double scale) {
        double w = doc.path("width").asDouble(1080);
        double h = doc.path("height").asDouble(1350);
        int pw = Math.max(1, (int) Math.round(w * scale));
        int ph = Math.max(1, (int) Math.round(h * scale));
        if ((long) pw * ph > MAX_PIXELS) {
            throw new IllegalArgumentException("Requested image is too large: " + pw + "x" + ph);
        }

        BufferedImage img = new BufferedImage(pw, ph, BufferedImage.TYPE_INT_ARGB);
        Graphics2D g = img.createGraphics();
        quality(g);
        g.scale(scale, scale);

        // Background
        g.setPaint(makePaint(doc.get("background"), 0, 0, w, h));
        g.fill(new Rectangle2D.Double(0, 0, w, h));

        for (JsonNode layer : doc.path("layers")) {
            if (layer.path("hidden").asBoolean(false)) continue;
            try {
                drawLayer(g, layer, scale);
            } catch (RuntimeException e) {
                // One broken layer should not break the whole poster.
                System.err.println("Skipping layer " + layer.path("id").asText() + ": " + e.getMessage());
            }
        }
        g.dispose();
        return img;
    }

    /** Render so that the longest side is `maxSide` pixels (thumbnails). */
    public BufferedImage renderFit(JsonNode doc, int maxSide) {
        double longest = Math.max(doc.path("width").asDouble(1080), doc.path("height").asDouble(1350));
        return render(doc, maxSide / longest);
    }

    static void quality(Graphics2D g) {
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_TEXT_ANTIALIASING, RenderingHints.VALUE_TEXT_ANTIALIAS_ON);
        g.setRenderingHint(RenderingHints.KEY_FRACTIONALMETRICS, RenderingHints.VALUE_FRACTIONALMETRICS_ON);
        g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
        g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
        g.setRenderingHint(RenderingHints.KEY_STROKE_CONTROL, RenderingHints.VALUE_STROKE_PURE);
    }

    // ------------------------------------------------------------------
    // Layers
    // ------------------------------------------------------------------
    private void drawLayer(Graphics2D g, JsonNode l, double scale) {
        float opacity = (float) Math.max(0, Math.min(1, l.path("opacity").asDouble(1)));
        if (opacity <= 0) return;

        JsonNode shadow = l.get("shadow");
        if (shadow != null && shadow.isObject()) drawShadow(g, l, shadow, opacity, scale);

        Graphics2D lg = (Graphics2D) g.create();
        lg.setComposite(AlphaComposite.getInstance(AlphaComposite.SRC_OVER, opacity));
        lg.transform(layerTransform(l));
        drawContent(lg, l);
        lg.dispose();
    }

    /** Rotation around the layer centre. */
    static AffineTransform layerTransform(JsonNode l) {
        double x = l.path("x").asDouble(), y = l.path("y").asDouble();
        double w = l.path("w").asDouble(), h = l.path("h").asDouble();
        double rot = l.path("rotation").asDouble(0);
        AffineTransform t = new AffineTransform();
        if (rot != 0) t.rotate(Math.toRadians(rot), x + w / 2, y + h / 2);
        return t;
    }

    private void drawContent(Graphics2D g, JsonNode l) {
        String type = l.path("type").asText();
        double x = l.path("x").asDouble(), y = l.path("y").asDouble();
        double w = l.path("w").asDouble(), h = l.path("h").asDouble();
        switch (type) {
            case "text" -> drawText(g, l);
            case "image" -> drawImage(g, l);
            default -> {
                Shape shape = shapeOf(l);
                if (shape == null) return;
                g.setPaint(makePaint(l.get("fill"), x, y, w, h));
                g.fill(shape);
                double sw = l.path("strokeWidth").asDouble(0);
                if (sw > 0 && l.hasNonNull("stroke")) {
                    g.setPaint(Colors.parse(l.path("stroke").asText()));
                    g.setStroke(new BasicStroke((float) sw, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
                    g.draw(shape);
                }
            }
        }
    }

    /** Outline of a shape layer, matching shapePath() in render.js. */
    static Shape shapeOf(JsonNode l) {
        double x = l.path("x").asDouble(), y = l.path("y").asDouble();
        double w = l.path("w").asDouble(), h = l.path("h").asDouble();
        switch (l.path("type").asText()) {
            case "rect": {
                double r = clampRadius(l.path("radius").asDouble(0), w, h);
                return new RoundRectangle2D.Double(x, y, w, h, r * 2, r * 2);
            }
            case "line":
                return new RoundRectangle2D.Double(x, y, w, h, h, h);
            case "ellipse":
                return new Ellipse2D.Double(x, y, w, h);
            case "triangle": {
                Path2D p = new Path2D.Double();
                p.moveTo(x + w / 2, y);
                p.lineTo(x + w, y + h);
                p.lineTo(x, y + h);
                p.closePath();
                return p;
            }
            case "star": {
                int n = Math.max(3, l.path("points").asInt(5));
                double inner = l.path("innerRatio").asDouble(0.45);
                double cx = x + w / 2, cy = y + h / 2;
                Path2D p = new Path2D.Double();
                for (int i = 0; i < n * 2; i++) {
                    double r = i % 2 == 0 ? 1 : inner;
                    double a = Math.PI * i / n - Math.PI / 2;
                    double px = cx + Math.cos(a) * (w / 2) * r, py = cy + Math.sin(a) * (h / 2) * r;
                    if (i == 0) p.moveTo(px, py); else p.lineTo(px, py);
                }
                p.closePath();
                return p;
            }
            default:
                return null;
        }
    }

    static double clampRadius(double r, double w, double h) {
        return Math.max(0, Math.min(r, Math.min(w, h) / 2));
    }

    // ------------------------------------------------------------------
    // Text
    // ------------------------------------------------------------------
    private void drawText(Graphics2D g, JsonNode l) {
        float size = (float) l.path("fontSize").asDouble(48);
        Font font = FontRegistry.get(l.path("fontFamily").asText("Inter"), l.path("fontWeight").asInt(400),
                l.path("italic").asBoolean(false), size);
        g.setFont(font);
        String text = l.path("text").asText("");
        if (l.path("uppercase").asBoolean(false)) text = text.toUpperCase();

        double x = l.path("x").asDouble(), y = l.path("y").asDouble(), w = l.path("w").asDouble();
        double lineHeight = size * l.path("lineHeight").asDouble(1.2);
        FontRenderContext frc = g.getFontRenderContext();
        List<String> lines = wrap(text, font, frc, w);

        // Canvas draws text from the top of the "em box"; Java draws from the baseline.
        LineMetrics lm = font.getLineMetrics("Hg", frc);
        double emAscent = size * lm.getAscent() / (lm.getAscent() + lm.getDescent());
        double pad = (lineHeight - size) / 2;
        String align = l.path("align").asText("left");

        g.setPaint(makePaint(l.get("fill"), x, y, w, Math.max(l.path("h").asDouble(), lineHeight * lines.size())));
        double sw = l.path("strokeWidth").asDouble(0);
        double fakeBold = FontRegistry.needsFakeBold(l.path("fontFamily").asText("Inter"), l.path("fontWeight").asInt(400))
                ? size * 0.012 * (l.path("fontWeight").asInt(400) - FontRegistry.defaultWeight(l.path("fontFamily").asText())) / 100.0 : 0;
        for (int i = 0; i < lines.size(); i++) {
            String line = lines.get(i);
            if (line.isEmpty()) continue;
            double lw = font.getStringBounds(line, frc).getWidth();
            double lx = switch (align) {
                case "center" -> x + (w - lw) / 2;
                case "right" -> x + w - lw;
                default -> x;
            };
            double baseline = y + pad + i * lineHeight + emAscent;
            TextLayout layout = new TextLayout(line, font, frc);
            layout.draw(g, (float) lx, (float) baseline);
            if (fakeBold > 0) { // thicken glyphs for bold weights (bundled variable fonts load as regular)
                g.setStroke(new BasicStroke((float) fakeBold, BasicStroke.CAP_ROUND, BasicStroke.JOIN_ROUND));
                g.draw(layout.getOutline(AffineTransform.getTranslateInstance(lx, baseline)));
            }
            if (sw > 0 && l.hasNonNull("stroke")) {
                Paint keep = g.getPaint();
                g.setPaint(Colors.parse(l.path("stroke").asText()));
                g.setStroke(new BasicStroke((float) sw));
                g.draw(layout.getOutline(AffineTransform.getTranslateInstance(lx, baseline)));
                g.setPaint(keep);
            }
        }
    }

    /** Word wrap identical to wrapText() in render.js. */
    static List<String> wrap(String text, Font font, FontRenderContext frc, double maxWidth) {
        List<String> lines = new ArrayList<>();
        for (String para : text.split("\n", -1)) {
            String line = "";
            for (String word : para.split(" ", -1)) {
                String test = line.isEmpty() ? word : line + " " + word;
                if (font.getStringBounds(test, frc).getWidth() > maxWidth && !line.isEmpty()) {
                    lines.add(line);
                    line = word;
                } else {
                    line = test;
                }
            }
            lines.add(line);
        }
        return lines;
    }

    // ------------------------------------------------------------------
    // Images (only embedded data: URLs - we never fetch remote URLs, which
    // keeps the server safe from SSRF attacks)
    // ------------------------------------------------------------------
    private void drawImage(Graphics2D g, JsonNode l) {
        double x = l.path("x").asDouble(), y = l.path("y").asDouble();
        double w = l.path("w").asDouble(), h = l.path("h").asDouble();
        double r = clampRadius(l.path("radius").asDouble(0), w, h);
        Shape clip = new RoundRectangle2D.Double(x, y, w, h, r * 2, r * 2);
        BufferedImage src = decodeDataUrl(l.path("src").asText(""));
        if (src == null) {
            g.setPaint(new Color(127, 127, 127, 64));
            g.fill(clip);
            return;
        }
        double iw = src.getWidth(), ih = src.getHeight();
        boolean contain = "contain".equals(l.path("fit").asText("cover"));
        double s = contain ? Math.min(w / iw, h / ih) : Math.max(w / iw, h / ih);
        double dw = iw * s, dh = ih * s;
        Graphics2D ig = (Graphics2D) g.create();
        ig.clip(clip);
        ig.drawImage(src, (int) Math.round(x + (w - dw) / 2), (int) Math.round(y + (h - dh) / 2),
                (int) Math.round(dw), (int) Math.round(dh), null);
        ig.dispose();
    }

    BufferedImage decodeDataUrl(String src) {
        if (!src.startsWith("data:image/") || !src.contains(";base64,")) return null;
        synchronized (imageCache) {
            String key = src.length() + ":" + src.hashCode();
            if (imageCache.containsKey(key)) return imageCache.get(key);
            BufferedImage img = null;
            try {
                byte[] bytes = Base64.getDecoder().decode(src.substring(src.indexOf(',') + 1));
                img = ImageIO.read(new ByteArrayInputStream(bytes));
            } catch (Exception e) {
                System.err.println("Bad embedded image: " + e.getMessage());
            }
            imageCache.put(key, img);
            return img;
        }
    }

    // ------------------------------------------------------------------
    // Paint (colour or gradient)
    // ------------------------------------------------------------------
    /** Same maths as makePaint() in render.js (angle 0 = bottom->top, 90 = left->right). */
    static Paint makePaint(JsonNode paint, double x, double y, double w, double h) {
        if (paint == null || paint.isNull()) return new Color(0, 0, 0, 0);
        if (paint.isTextual()) return Colors.parse(paint.asText());
        JsonNode stops = paint.path("stops");
        if (!stops.isArray() || stops.size() == 0) return new Color(0, 0, 0, 0);
        if (stops.size() == 1) return Colors.parse(stops.get(0).path("color").asText());

        float[] fractions = new float[stops.size()];
        Color[] colors = new Color[stops.size()];
        float last = -1f;
        for (int i = 0; i < stops.size(); i++) {
            float f = (float) Math.max(0, Math.min(1, stops.get(i).path("offset").asDouble()));
            if (f <= last) f = Math.min(1f, last + 0.0001f); // Java needs strictly increasing fractions
            fractions[i] = f;
            last = f;
            colors[i] = Colors.parse(stops.get(i).path("color").asText());
        }
        if (fractions[fractions.length - 1] > 1f) return colors[0];

        double cx = x + w / 2, cy = y + h / 2;
        if ("radial".equals(paint.path("type").asText())) {
            float radius = (float) Math.max(0.5, Math.hypot(w, h) / 2);
            return new RadialGradientPaint(new Point2D.Double(cx, cy), radius, fractions, colors,
                    MultipleGradientPaint.CycleMethod.NO_CYCLE);
        }
        double a = Math.toRadians(paint.path("angle").asDouble(180));
        double dx = Math.sin(a), dy = -Math.cos(a);
        double half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
        if (half < 0.01) return colors[0];
        return new LinearGradientPaint(new Point2D.Double(cx - dx * half, cy - dy * half),
                new Point2D.Double(cx + dx * half, cy + dy * half), fractions, colors);
    }

    // ------------------------------------------------------------------
    // Drop shadow: draw the layer into a small image, keep only its alpha,
    // blur it (3 box blurs ~ a gaussian blur) and tint it with the shadow colour.
    // ------------------------------------------------------------------
    private void drawShadow(Graphics2D g, JsonNode l, JsonNode shadow, float opacity, double scale) {
        double blur = Math.max(0, shadow.path("blur").asDouble(0));
        double ox = shadow.path("x").asDouble(0), oy = shadow.path("y").asDouble(0);
        Color color = Colors.parse(shadow.path("color").asText("#000000"));
        if (color.getAlpha() == 0) return;

        Rectangle2D bounds = layerTransform(l).createTransformedShape(new Rectangle2D.Double(
                l.path("x").asDouble(), l.path("y").asDouble(), l.path("w").asDouble(), l.path("h").asDouble())).getBounds2D();
        double margin = blur * 1.5 + 2;
        int iw = (int) Math.ceil((bounds.getWidth() + margin * 2) * scale);
        int ih = (int) Math.ceil((bounds.getHeight() + margin * 2) * scale);
        if (iw <= 0 || ih <= 0 || (long) iw * ih > MAX_PIXELS) return;

        BufferedImage tmp = new BufferedImage(iw, ih, BufferedImage.TYPE_INT_ARGB);
        Graphics2D tg = tmp.createGraphics();
        quality(tg);
        tg.scale(scale, scale);
        tg.translate(-bounds.getX() + margin, -bounds.getY() + margin);
        tg.transform(layerTransform(l));
        drawContent(tg, l);
        tg.dispose();

        int radius = (int) Math.round(blur / 2 * scale); // canvas shadowBlur ~ 2 x sigma
        int[] alpha = new int[iw * ih];
        for (int i = 0; i < alpha.length; i++) alpha[i] = tmp.getRGB(i % iw, i / iw) >>> 24;
        for (int pass = 0; pass < 3 && radius > 0; pass++) {
            alpha = boxBlur(alpha, iw, ih, radius, true);
            alpha = boxBlur(alpha, iw, ih, radius, false);
        }
        int rgb = color.getRGB() & 0xFFFFFF;
        double ca = color.getAlpha() / 255.0;
        for (int i = 0; i < alpha.length; i++) {
            int a = (int) Math.round(alpha[i] * ca);
            tmp.setRGB(i % iw, i / iw, (a << 24) | rgb);
        }
        Graphics2D sg = (Graphics2D) g.create();
        sg.setComposite(AlphaComposite.getInstance(AlphaComposite.SRC_OVER, opacity));
        sg.translate(bounds.getX() - margin + ox, bounds.getY() - margin + oy);
        sg.scale(1 / scale, 1 / scale);
        sg.drawImage(tmp, 0, 0, null);
        sg.dispose();
    }

    /** One horizontal or vertical box-blur pass using a running sum (fast). */
    static int[] boxBlur(int[] src, int w, int h, int r, boolean horizontal) {
        int[] out = new int[src.length];
        int outer = horizontal ? h : w, inner = horizontal ? w : h;
        for (int o = 0; o < outer; o++) {
            int sum = 0;
            for (int i = -r; i <= r; i++) sum += src[idx(o, Math.max(0, Math.min(inner - 1, i)), w, horizontal)];
            for (int i = 0; i < inner; i++) {
                out[idx(o, i, w, horizontal)] = sum / (2 * r + 1);
                int add = Math.min(inner - 1, i + r + 1), sub = Math.max(0, i - r);
                sum += src[idx(o, add, w, horizontal)] - src[idx(o, sub, w, horizontal)];
            }
        }
        return out;
    }

    private static int idx(int outer, int inner, int w, boolean horizontal) {
        return horizontal ? outer * w + inner : inner * w + outer;
    }
}
