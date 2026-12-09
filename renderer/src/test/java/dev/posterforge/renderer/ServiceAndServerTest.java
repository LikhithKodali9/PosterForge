package dev.posterforge.renderer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Base64;
import java.util.Map;
import org.junit.jupiter.api.Test;

class ServiceAndServerTest {
    private static final String DOC = "{\"doc\":{\"width\":200,\"height\":250,\"background\":\"#222222\",\"layers\":["
            + "{\"type\":\"star\",\"x\":50,\"y\":50,\"w\":100,\"h\":100,\"fill\":\"#ffcc00\"}]},\"maxSide\":100}";

    @Test
    void httpServerRendersPng() throws Exception {
        HttpServer server = RendererApp.start(0);
        try {
            HttpClient http = HttpClient.newHttpClient();
            String base = "http://localhost:" + server.getAddress().getPort();
            assertEquals(200, http.send(HttpRequest.newBuilder(URI.create(base + "/health")).build(),
                    HttpResponse.BodyHandlers.ofString()).statusCode());

            HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(base + "/render"))
                    .POST(HttpRequest.BodyPublishers.ofString(DOC)).build(), HttpResponse.BodyHandlers.ofString());
            assertEquals(200, res.statusCode());
            JsonNode body = RenderService.JSON.readTree(res.body());
            assertEquals(80, body.get("width").asInt());
            assertEquals(100, body.get("height").asInt());
            byte[] png = Base64.getDecoder().decode(body.get("imageBase64").asText());
            assertEquals((byte) 0x89, png[0]);
            assertEquals('P', png[1]);

            HttpResponse<String> bad = http.send(HttpRequest.newBuilder(URI.create(base + "/render"))
                    .POST(HttpRequest.BodyPublishers.ofString("{\"nope\":1}")).build(), HttpResponse.BodyHandlers.ofString());
            assertEquals(400, bad.statusCode());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void lambdaHandlerRendersAndReportsErrors() throws Exception {
        @SuppressWarnings("unchecked")
        Map<String, Object> event = RenderService.JSON.readValue(DOC, Map.class);
        event.put("action", "render");
        Map<String, Object> out = new LambdaHandler().handleRequest(event, null);
        assertTrue(out.containsKey("imageBase64"));

        Map<String, Object> err = new LambdaHandler().handleRequest(Map.of("action", "explode"), null);
        assertTrue(err.get("error").toString().contains("Unknown action"));
    }
}
