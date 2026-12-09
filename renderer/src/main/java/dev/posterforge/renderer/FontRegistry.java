package dev.posterforge.renderer;

import java.awt.Font;
import java.awt.font.TextAttribute;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Loads the fonts bundled in src/main/resources/fonts so server renders use
 * the same typefaces as the browser. Unknown fonts fall back to Java's
 * logical fonts (SansSerif / Serif / Monospaced).
 */
public final class FontRegistry {
    private static final Map<String, String> FILES = Map.of(
            "space grotesk", "SpaceGrotesk.ttf",
            "inter", "Inter.ttf",
            "bebas neue", "BebasNeue.ttf",
            "archivo black", "ArchivoBlack.ttf",
            "dm serif display", "DMSerifDisplay.ttf",
            "pacifico", "Pacifico.ttf",
            "playfair display", "PlayfairDisplay.ttf",
            "playfair display italic", "PlayfairDisplay-Italic.ttf",
            "jetbrains mono", "JetBrainsMono.ttf");

    private static final Map<String, Font> CACHE = new HashMap<>();

    private FontRegistry() { }

    /** A font for the given CSS-like family / weight / italic / size. */
    public static synchronized Font get(String family, int weight, boolean italic, float size) {
        String key = family == null ? "" : family.toLowerCase();
        Font base = null;
        if (italic && FILES.containsKey(key + " italic")) {
            base = load(key + " italic");
            if (base != null) italic = false; // the file is already italic
        }
        if (base == null) base = load(key);
        if (base == null) base = new Font(fallbackFamily(key), Font.PLAIN, 12);

        int style = Font.PLAIN;
        // Bundled fonts are thickened by the renderer instead (see needsFakeBold).
        if (weight >= 600 && !FILES.containsKey(key)) style |= Font.BOLD;
        if (italic) style |= Font.ITALIC;
        Font f = base.deriveFont(style, size);
        // Kerning + ligatures look closer to the browser.
        return f.deriveFont(Map.of(TextAttribute.KERNING, TextAttribute.KERNING_ON,
                TextAttribute.LIGATURES, TextAttribute.LIGATURES_ON));
    }

    /**
     * Bundled variable fonts load at their regular weight in Java2D, so bold
     * text gets a thin outline stroke to look like the browser's bold.
     */
    public static boolean needsFakeBold(String family, int weight) {
        String key = family == null ? "" : family.toLowerCase();
        boolean heavyFace = key.equals("archivo black") || key.equals("bebas neue") || key.equals("pacifico");
        return weight >= 500 && FILES.containsKey(key) && !heavyFace;
    }

    /** Weight of the default instance of each bundled variable font. */
    public static int defaultWeight(String family) {
        return "space grotesk".equalsIgnoreCase(family) ? 300 : 400;
    }

    private static Font load(String key) {
        if (CACHE.containsKey(key)) return CACHE.get(key);
        String file = FILES.get(key);
        Font font = null;
        if (file != null) {
            try (InputStream in = FontRegistry.class.getResourceAsStream("/fonts/" + file)) {
                if (in != null) font = Font.createFont(Font.TRUETYPE_FONT, in);
            } catch (Exception e) {
                System.err.println("Could not load font " + file + ": " + e.getMessage());
            }
        }
        CACHE.put(key, font);
        return font;
    }

    static String fallbackFamily(String key) {
        if (key.contains("mono") || key.contains("courier")) return Font.MONOSPACED;
        if (key.contains("serif") && !key.contains("sans") || key.contains("georgia") || key.contains("playfair")) return Font.SERIF;
        return Font.SANS_SERIF;
    }
}
