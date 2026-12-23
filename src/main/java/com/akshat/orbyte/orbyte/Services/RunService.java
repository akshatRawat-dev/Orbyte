package com.akshat.orbyte.orbyte.Services;

import org.springframework.stereotype.Service;
import java.io.IOException;
import java.util.*;

@Service
public class RunService {

    public record Run(String name, Process process) {}

    public Run start(String language, String code) throws IOException {
        String name = "run-" + UUID.randomUUID();
        var command = new ArrayList<>(List.of(
                "docker", "run", "-i", "--rm", "--init", "--name", name,
                "--network", "none", "--memory", "256m", "--cpus", "1",
                "--pids-limit", "128", "--read-only", "--tmpfs", "/tmp",
                "--user", "65534:65534", "--cap-drop", "ALL",
                "--security-opt", "no-new-privileges", "-e", "CODE=" + code));

        command.addAll(switch (language) {
            case "python" -> List.of("python:3.12-slim", "sh", "-c",
                    "exec python -u -c \"$CODE\"");
            case "java" -> List.of("eclipse-temurin:21-jdk", "sh", "-c",
                    "printf '%s' \"$CODE\" > /tmp/Main.java && exec java /tmp/Main.java");
            default -> throw new IllegalArgumentException("Unsupported language");
        });

        return new Run(name, new ProcessBuilder(command).redirectErrorStream(true).start());
    }

    public void kill(Run run) {
        try {
            new ProcessBuilder("docker", "kill", run.name()).start().waitFor();
        } catch (IOException ignored) {
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        run.process().destroyForcibly();
    }
}