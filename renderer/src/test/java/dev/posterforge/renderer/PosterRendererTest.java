package dev.posterforge.renderer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.Base64;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;

class PosterRendererTest {
    private final PosterRenderer renderer = new PosterRenderer();

    private static JsonNode json(String s) throws Exception {
        return RenderService.JSON.readTree(s.replace('\'', '"'));
    }

    private static Color px(BufferedImage img, int x, int y) {
        return new Color(img.getRGB(x, y), true);
    }

    @Test
    void rendersBackgroundAtRequestedScale() throws Exception {
        BufferedImage img = renderer.render(json("{'width':200,'height':100,'background':'#ff0000','layers':[]}"), 0.5);
        assertEquals(100, img.getWidth());
        assertEquals(50, img.getHeight());
        assertEquals(new Color(255, 0, 0), px(img, 10, 10));
    }

    @Test
    void drawsShapesInOrder() throws Exception {
        BufferedImage img = renderer.render(json("{'width':100,'height':100,'background':'#000000','layers':["
                + "{'type':'rect','x':0,'y':0,'w':50,'h':50,'fill':'#00ff00','radius':0},"
                + "{'type':'ellipse','x':20,'y':20,'w':60,'h':60,'fill':'#0000ff'}]}"), 1);
        assertEquals(new Color(0, 255, 0), px(img, 5, 5));      // rect corner
        assertEquals(new Color(0, 0, 255), px(img, 50, 50));    // ellipse on top
        assertEquals(new Color(0, 0, 0), px(img, 95, 5));       // untouched background
    }

    @Test
    void hiddenAndTransparentLayersAreSkipped() throws Exception {
        BufferedImage img = renderer.render(json("{'width':50,'height':50,'background':'#ffffff','layers':["
                + "{'type':'rect','x':0,'y':0,'w':50,'h':50,'fill':'#ff0000','hidden':true},"
                + "{'type':'rect','x':0,'y':0,'w':50,'h':50,'fill':'#ff0000','opacity':0}]}"), 1);
        assertEquals(Color.WHITE, px(img, 25, 25));
    }

    @Test
    void rotationIsAroundTheCentre() throws Exception {
        // A thin horizontal bar rotated 90 degrees becomes vertical.
        BufferedImage img = renderer.render(json("{'width':100,'height':100,'background':'#000000','layers':["
                + "{'type':'rect','x':0,'y':45,'w':100,'h':10,'fill':'#ffffff','radius':0,'rotation':90}]}"), 1);
        assertEquals(Color.WHITE, px(img, 50, 10));
        assertEquals(Color.BLACK, px(img, 10, 50));
    }

    @Test
    void linearGradientRunsLeftToRightAt90Degrees() throws Exception {
        BufferedImage img = renderer.render(json("{'width':100,'height':10,'layers':[],'background':"
                + "{'type':'linear','angle':90,'stops':[{'offset':0,'color':'#000000'},{'offset':1,'color':'#ffffff'}]}}"), 1);
        assertTrue(px(img, 2, 5).getRed() < 20);
        assertTrue(px(img, 97, 5).getRed() > 235);
    }

    @Test
    void textIsDrawn() throws Exception {
        BufferedImage img = renderer.render(json("{'width':400,'height':200,'background':'#000000','layers':["
                + "{'type':'text','x':20,'y':20,'w':360,'h':100,'text':'HELLO WORLD','fill':'#ffffff',"
                + "'fontFamily':'Inter','fontSize':64,'fontWeight':700,'lineHeight':1.1,'align':'left'}]}"), 1);
        int white = 0;
        for (int y = 0; y < 200; y++) for (int x = 0; x < 400; x++) if (px(img, x, y).getRed() > 200) white++;
        assertTrue(white > 500, "expected visible text pixels, got " + white);
    }

    @Test
    void wrapsLongTextLikeTheBrowser() {
        var font = FontRegistry.get("Inter", 400, false, 20);
        var frc = new java.awt.font.FontRenderContext(null, true, true);
        assertTrue(PosterRenderer.wrap("one two three four five six seven", font, frc, 90).size() >= 3);
        assertEquals(2, PosterRenderer.wrap("first\nsecond", font, frc, 1000).size());
    }

    @Test
    void embeddedImagesAreDrawn() throws Exception {
        BufferedImage red = new BufferedImage(4, 4, BufferedImage.TYPE_INT_RGB);
        for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) red.setRGB(x, y, 0xff0000);
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        ImageIO.write(red, "png", buf);
        String src = "data:image/png;base64," + Base64.getEncoder().encodeToString(buf.toByteArray());
        BufferedImage img = renderer.render(json("{'width':50,'height':50,'background':'#000000','layers':["
                + "{'type':'image','x':10,'y':10,'w':30,'h':30,'fit':'cover','src':'" + src + "'}]}"), 1);
        assertEquals(new Color(255, 0, 0), px(img, 25, 25));
    }

    @Test
    void remoteImageUrlsAreIgnored() throws Exception {
        BufferedImage img = renderer.render(json("{'width':50,'height':50,'background':'#000000','layers':["
                + "{'type':'image','x':0,'y':0,'w':50,'h':50,'src':'http://169.254.169.254/latest'}]}"), 1);
        assertNotEquals(new Color(255, 0, 0), px(img, 25, 25)); // placeholder only, no network call
    }

    @Test
    void shadowDarkensAroundTheShape() throws Exception {
        BufferedImage img = renderer.render(json("{'width':100,'height':100,'background':'#ffffff','layers':["
                + "{'type':'rect','x':30,'y':30,'w':40,'h':40,'fill':'#ffffff','radius':0,"
                + "'shadow':{'color':'#000000','blur':10,'x':0,'y':10}}]}"), 1);
        assertTrue(px(img, 50, 75).getRed() < 230, "shadow should be visible below the box");
        assertEquals(Color.WHITE, px(img, 50, 50));
    }

    @Test
    void refusesHugeImages() throws Exception {
        assertThrows(IllegalArgumentException.class,
                () -> renderer.render(json("{'width':8000,'height':8000,'layers':[]}"), 4));
    }

    @Test
    void renderFitLimitsTheLongestSide() throws Exception {
        BufferedImage img = renderer.renderFit(json("{'width':1080,'height':1350,'background':'#123456','layers':[]}"), 480);
        assertEquals(480, img.getHeight());
        assertEquals(384, img.getWidth());
    }
}
