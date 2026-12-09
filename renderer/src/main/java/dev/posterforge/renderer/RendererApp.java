package dev.posterforge.renderer;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Map;
import java.util.concurrent.Executors;
import javax.imageio.ImageIO;

/**
 * Entry point. Two ways to use it:
 *
 *  1. HTTP service (default, used by docker-compose):
 *       java -jar posterforge-renderer.jar
 *       GET  /health
 *       POST /render   {"doc": {...}, "scale": 1}     -> JSON with base64 PNG
 *       POST /palette  {"imageBase64": "..."}          -> {"colors": [...]}
 *
 *  2. Command line (handy for testing a poster file):
 *       java -jar posterforge-renderer.jar render poster.json out.png [scale]
 *
 * Uses the JDK's built-in HTTP server, so there are no web framework dependencies.
 */
public final class RendererApp {
    private static final int MAX_BODY = 8 * 1024 * 1024;

    private RendererApp() { }

    public static void main(String[] args) throws Exception {
        System.setProperty("java.awt.headless", "true");
        if (args.length >= 3 && args[0].equals("render")) {
            cli(args);
            return;
        }
        int port = Integer.parseInt(System.getenv().getOrDefault("PORT", "8080"));
        HttpServer server = start(port);
        System.out.println("PosterForge renderer listening on http://localhost:" + server.getAddress().getPort());
    }

    /** Starts the server (port 0 = pick a free port, used by tests). */
    public static HttpServer start(int port) throws IOException {
        RenderService service = new RenderService();
        HttpServer server = HttpServer.create(new InetSocketAddress(port), 0);
        server.setExecutor(Executors.newFixedThreadPool(Math.max(2, Runtime.getRuntime().availableProcessors())));
        server.createContext("/health", ex -> send(ex, 200, Map.of("status", "ok", "service", "posterforge-renderer")));
        server.createContext("/render", ex -> handle(ex, service, "render"));
        server.createContext("/palette", ex -> handle(ex, service, "palette"));
        server.start();
        return server;
    }

    private static void handle(HttpExchange ex, RenderService service, String action) throws IOException {
        long started = System.nanoTime();
        try {
            if (!"POST".equals(ex.getRequestMethod())) {
                send(ex, 405, Map.of("error", "Use POST"));
                return;
            }
            byte[] body = readLimited(ex.getRequestBody());
            JsonNode json = RenderService.JSON.readTree(body);
            send(ex, 200, service.handle(action, json));
        } catch (IllegalArgumentException e) {
            send(ex, 400, Map.of("error", e.getMessage()));
        } catch (Exception e) {
            e.printStackTrace();
            send(ex, 500, Map.of("error", "Render failed: " + e.getMessage()));
        } finally {
            System.out.printf("%s /%s %dms%n", ex.getRequestMethod(), action, (System.nanoTime() - started) / 1_000_000);
        }
    }

    private static byte[] readLimited(InputStream in) throws IOException {
        byte[] data = in.readNBytes(MAX_BODY + 1);
        if (data.length > MAX_BODY) throw new IllegalArgumentException("Request body too large");
        return data;
    }

    private static void send(HttpExchange ex, int status, Object body) throws IOException {
        byte[] bytes = RenderService.JSON.writeValueAsString(body).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = ex.getResponseBody()) {
            out.write(bytes);
        }
    }

    private static void cli(String[] args) throws IOException {
        JsonNode doc = RenderService.JSON.readTree(Files.readAllBytes(new File(args[1]).toPath()));
        double scale = args.length > 3 ? Double.parseDouble(args[3]) : 1;
        ImageIO.write(new PosterRenderer().render(doc, scale), "png", new File(args[2]));
        System.out.println("Wrote " + args[2]);
    }
}
