package com.akshat.orbyte.orbyte.Services;

import org.springframework.stereotype.Service;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

@Service
public class RunService {

    public String runPython(String code) throws IOException, InterruptedException {
        String name = "run-" + UUID.randomUUID();
        Process p = new ProcessBuilder(
                "docker", "run", "-i", "--rm", "--name", name,
                "--network", "none", "--memory", "128m", "--cpus", "0.5",
                "--pids-limit", "64", "--read-only", "--user", "65534:65534",
                "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
                "python:3.12-slim", "python", "-")
                .redirectErrorStream(true)
                .start();

        var out = new ByteArrayOutputStream();
        var reader = new Thread(() -> {
            try (var in = p.getInputStream()) {
                out.write(in.readNBytes(10_000));                // keep only 10 KB
                in.transferTo(OutputStream.nullOutputStream());  // discard the rest
            } catch (IOException ignored) {}
        });
        reader.start();

        try (var stdin = p.getOutputStream()) {
            stdin.write(code.getBytes(StandardCharsets.UTF_8));
        }

        if (!p.waitFor(10, TimeUnit.SECONDS)) {
            new ProcessBuilder("docker", "kill", name).start().waitFor();
            p.destroyForcibly();
            return "Time limit exceeded";
        }
        reader.join();
        return out.toString(StandardCharsets.UTF_8);
    }
}