// Keep authorization in memory and the OpenAPI document on this origin.
window.onload = () => {
    window.ui = SwaggerUIBundle({
        url: "/openapi.json",
        dom_id: "#swagger-ui",
        validatorUrl: null,
        persistAuthorization: false,
        requestInterceptor(request) {
            // MCP requires both response formats even for stateless JSON calls.
            if (new URL(request.url, location.href).pathname === "/mcp") {
                request.headers.accept = "application/json, text/event-stream"
            }
            return request
        },
    })
}
