package dev.posterforge.renderer;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.imageio.ImageIO;

/**
 * The actual work, shared by the HTTP server (RendererApp) and AWS Lambda
 * (LambdaHandler). Input and output are plain JSON maps.
 *
 *   render:  { doc, scale?, maxSide?, format? "png"|"jpg" } -> { imageBase64, width, height, contentType }
 *   palette: { imageBase64, k? }                            -> { colors: ["#...", ...] }
 */
public class RenderService {
    public static final ObjectMapper JSON = new ObjectMapper();
    private final PosterRenderer renderer = new PosterRenderer();

    public Map<String, Object> handle(String action, JsonNode body) throws IOException {
        return switch (action) {
            case "render" -> render(body);
            case "palette" -> palette(body);
            case "health" -> Map.of("status", "ok");
            default -> throw new IllegalArgumentException("Unknown action: " + action);
        };
    }

    public Map<String, Object> render(JsonNode body) throws IOException {
        JsonNode doc = body.path("doc");
        if (!doc.isObject() || !doc.path("layers").isArray()) {
            throw new IllegalArgumentException("Body must contain a poster 'doc' with a 'layers' array");
        }
        BufferedImage img = body.hasNonNull("maxSide")
                ? renderer.renderFit(doc, Math.max(16, Math.min(4096, body.path("maxSide").asInt())))
                : renderer.render(doc, Math.max(0.05, Math.min(4, body.path("scale").asDouble(1))));
        String format = "jpg".equals(body.path("format").asText("png")) ? "jpg" : "png";
        byte[] bytes = encode(img, format);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("imageBase64", Base64.getEncoder().encodeToString(bytes));
        out.put("width", img.getWidth());
        out.put("height", img.getHeight());
        out.put("contentType", format.equals("png") ? "image/png" : "image/jpeg");
        return out;
    }

    public Map<String, Object> palette(JsonNode body) throws IOException {
        byte[] bytes = Base64.getDecoder().decode(body.path("imageBase64").asText(""));
        BufferedImage img = ImageIO.read(new ByteArrayInputStream(bytes));
        if (img == null) throw new IllegalArgumentException("Could not read the image");
        int k = Math.max(2, Math.min(10, body.path("k").asInt(5)));
        List<String> colors = PaletteExtractor.extract(img, k, 8);
        return Map.of("colors", colors);
    }

    static byte[] encode(BufferedImage img, String format) throws IOException {
        BufferedImage out = img;
        if (format.equals("jpg")) { // JPEG has no transparency: flatten onto RGB
            out = new BufferedImage(img.getWidth(), img.getHeight(), BufferedImage.TYPE_INT_RGB);
            out.createGraphics().drawImage(img, 0, 0, java.awt.Color.WHITE, null);
        }
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        ImageIO.write(out, format, buf);
        return buf.toByteArray();
    }
}
