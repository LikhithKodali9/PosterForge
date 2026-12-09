package dev.posterforge.renderer;

import java.awt.Color;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Parses the colour strings used in poster documents:
 * "#rgb", "#rrggbb", "#rrggbbaa", "rgb(r,g,b)", "rgba(r,g,b,a)" and "transparent".
 */
public final class Colors {
    private static final Pattern RGBA = Pattern.compile(
            "rgba?\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)\\s*(?:,\\s*([\\d.]+)\\s*)?\\)");

    private Colors() { }

    public static Color parse(String value) {
        if (value == null) return new Color(0, 0, 0, 0);
        String s = value.trim().toLowerCase();
        if (s.equals("transparent") || s.isEmpty()) return new Color(0, 0, 0, 0);
        try {
            if (s.startsWith("#")) {
                String hex = s.substring(1);
                if (hex.length() == 3 || hex.length() == 4) {
                    StringBuilder b = new StringBuilder();
                    for (char c : hex.toCharArray()) b.append(c).append(c);
                    hex = b.toString();
                }
                int r = Integer.parseInt(hex.substring(0, 2), 16);
                int g = Integer.parseInt(hex.substring(2, 4), 16);
                int bl = Integer.parseInt(hex.substring(4, 6), 16);
                int a = hex.length() >= 8 ? Integer.parseInt(hex.substring(6, 8), 16) : 255;
                return new Color(r, g, bl, a);
            }
            Matcher m = RGBA.matcher(s);
            if (m.matches()) {
                int a = m.group(4) == null ? 255 : (int) Math.round(Double.parseDouble(m.group(4)) * 255);
                return new Color(clamp(m.group(1)), clamp(m.group(2)), clamp(m.group(3)), Math.max(0, Math.min(255, a)));
            }
        } catch (RuntimeException ignored) {
            // fall through to the default colour
        }
        return Color.BLACK;
    }

    private static int clamp(String v) {
        return Math.max(0, Math.min(255, Integer.parseInt(v)));
    }

    public static String toHex(int r, int g, int b) {
        return String.format("#%02x%02x%02x", r, g, b);
    }
}
