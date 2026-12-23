package com.akshat.orbyte.orbyte.Services;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.TimeUnit;

@Service
public class RunService {

    public record RunResponse(String output, int exitCode, long timeMs) {}

    public RunResponse runLangs( String language, String code) throws IOException, InterruptedException {
        String name = "run-" + UUID.randomUUID();

        var command = new ArrayList<>(List.of(
                "docker", "run", "-i", "--rm", "--name", name,
                "--network", "none", "--memory", "256m", "--cpus", "1",
                "--pids-limit", "128", "--read-only", "--tmpfs", "/tmp",
                "--user", "65534:65534", "--cap-drop", "ALL",
                "--security-opt", "no-new-privileges"));

        command.addAll(switch (language) {
            case "python" -> List.of("python:3.12-slim", "python", "-");
            case "java" -> List.of("eclipse-temurin:21-jdk", "sh", "-c",
                    "cat > /tmp/Main.java && java /tmp/Main.java");
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported language");
        });

        long start = System.currentTimeMillis();
        Process p = new ProcessBuilder(command).redirectErrorStream(true).start();

        var out = new ByteArrayOutputStream();
        var reader = new Thread(() -> {
            try (var in = p.getInputStream()) {
                out.write(in.readNBytes(10_000));
                in.transferTo(OutputStream.nullOutputStream());
            } catch (IOException ignored) {}
        });
        reader.start();

        try (var stdin = p.getOutputStream()) {
            stdin.write(code.getBytes(StandardCharsets.UTF_8));
        }

        if (!p.waitFor(10, TimeUnit.SECONDS)) {
            new ProcessBuilder("docker", "kill", name).start().waitFor();
            p.destroyForcibly();
            return new RunResponse("Time limit exceeded", -1, System.currentTimeMillis() - start);
        }
        reader.join();
        return new RunResponse(out.toString(StandardCharsets.UTF_8),
                p.exitValue(), System.currentTimeMillis() - start);
    }
}