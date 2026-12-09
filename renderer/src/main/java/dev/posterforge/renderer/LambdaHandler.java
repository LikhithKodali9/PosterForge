package dev.posterforge.renderer;

import com.amazonaws.services.lambda.runtime.Context;
import com.amazonaws.services.lambda.runtime.RequestHandler;
import com.fasterxml.jackson.databind.JsonNode;

import java.util.Map;

/**
 * AWS Lambda entry point. The Python API invokes this function directly with
 * a JSON payload like {"action": "render", "doc": {...}, "maxSide": 480}.
 *
 * Handler string in Terraform: dev.posterforge.renderer.LambdaHandler::handleRequest
 */
public class LambdaHandler implements RequestHandler<Map<String, Object>, Map<String, Object>> {
    static {
        System.setProperty("java.awt.headless", "true");
    }

    // Created once per Lambda container and reused between invocations ("warm starts").
    private final RenderService service = new RenderService();

    @Override
    public Map<String, Object> handleRequest(Map<String, Object> event, Context context) {
        try {
            JsonNode body = RenderService.JSON.valueToTree(event);
            String action = body.path("action").asText("render");
            return service.handle(action, body);
        } catch (Exception e) {
            if (context != null) context.getLogger().log("Render error: " + e);
            return Map.of("error", String.valueOf(e.getMessage()));
        }
    }
}
