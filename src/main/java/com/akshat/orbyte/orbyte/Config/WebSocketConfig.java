package com.akshat.orbyte.orbyte.Config;

import com.akshat.orbyte.orbyte.Controller.RunSocketHandler;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.socket.config.annotation.*;

@Configuration
@EnableWebSocket
public class WebSocketConfig implements WebSocketConfigurer {

    private final RunSocketHandler handler;

    public WebSocketConfig(RunSocketHandler handler) {
        this.handler = handler;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/ws/run").setAllowedOrigins("http://localhost:5173");
    }
}