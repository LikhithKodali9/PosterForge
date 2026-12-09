package dev.posterforge.renderer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.awt.Color;
import java.awt.image.BufferedImage;
import java.util.List;
import org.junit.jupiter.api.Test;

class ColorsAndPaletteTest {
    @Test
    void parsesAllColourFormats() {
        assertEquals(new Color(255, 0, 0), Colors.parse("#f00"));
        assertEquals(new Color(18, 52, 86), Colors.parse("#123456"));
        assertEquals(new Color(18, 52, 86, 128), Colors.parse("#12345680"));
        assertEquals(new Color(10, 20, 30, 128), Colors.parse("rgba(10, 20, 30, 0.5)"));
        assertEquals(new Color(1, 2, 3), Colors.parse("rgb(1,2,3)"));
        assertEquals(0, Colors.parse("transparent").getAlpha());
        assertEquals(Color.BLACK, Colors.parse("not-a-colour"));
    }

    @Test
    void paletteFindsTheTwoMainColours() {
        BufferedImage img = new BufferedImage(100, 100, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < 100; y++) {
            for (int x = 0; x < 100; x++) img.setRGB(x, y, x < 70 ? 0x1e90ff : 0xffd700);
        }
        List<String> colors = PaletteExtractor.extract(img, 4, 8);
        assertEquals("#1e90ff", colors.get(0)); // most common first
        assertTrue(colors.contains("#ffd700"));
        assertEquals(2, colors.size());          // near-duplicates removed
    }
}
