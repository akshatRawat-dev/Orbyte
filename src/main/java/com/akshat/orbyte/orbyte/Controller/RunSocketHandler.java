package com.akshat.orbyte.orbyte.Controller;

import com.akshat.orbyte.orbyte.Services.RunService;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.*;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.json.JsonMapper;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.*;

@Component
public class RunSocketHandler extends TextWebSocketHandler {

    private final RunService runService;
    private final JsonMapper json = JsonMapper.builder().build();
    private final Map<String, RunService.Run> runs = new ConcurrentHashMap<>();

    public RunSocketHandler(RunService runService) {
        this.runService = runService;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        session.setTextMessageSizeLimit(100_000);
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        var msg = json.readTree(message.getPayload());
        var run = runs.get(session.getId());

        switch (msg.path("type").asString()) {
            case "run" -> {
                if (run != null) return;
                RunService.Run started;
                try {
                    started = runService.start(msg.path("language").asString(),
                            msg.path("code").asString());
                } catch (Exception e) {
                    send(session, Map.of("type", "output", "data", "Could not start the run: " + e.getMessage()));
                    send(session, Map.of("type", "exit", "code", 1, "timeMs", 0));
                    return;
                }
                runs.put(session.getId(), started);
                new Thread(() -> stream(session, started)).start();
            }
            case "input" -> {
                if (run == null) return;
                var stdin = run.process().getOutputStream();
                stdin.write((msg.path("data").asString() + "\n").getBytes(StandardCharsets.UTF_8));
                stdin.flush();
            }
        }
    }

    private void stream(WebSocketSession session, RunService.Run run) {
        long start = System.currentTimeMillis();
        CompletableFuture.delayedExecutor(60, TimeUnit.SECONDS).execute(() -> {
            if (run.process().isAlive()) runService.kill(run);
        });

        try (var reader = new InputStreamReader(run.process().getInputStream(), StandardCharsets.UTF_8)) {
            char[] buffer = new char[1024];
            int sent = 0, n;
            while ((n = reader.read(buffer)) != -1) {
                int length = Math.min(n, 10_000 - sent);   // cap the output
                if (length > 0) {
                    send(session, Map.of("type", "output", "data", new String(buffer, 0, length)));
                    sent += length;
                }
            }
            int code = run.process().waitFor();
            runs.remove(session.getId());
            send(session, Map.of("type", "exit", "code", code,
                    "timeMs", System.currentTimeMillis() - start));
        } catch (Exception e) {
            runService.kill(run);
            runs.remove(session.getId());
        }
    }

    private void send(WebSocketSession session, Map<String, Object> data) throws IOException {
        session.sendMessage(new TextMessage(json.writeValueAsString(data)));
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        var run = runs.remove(session.getId());
        if (run != null) runService.kill(run);
    }
}