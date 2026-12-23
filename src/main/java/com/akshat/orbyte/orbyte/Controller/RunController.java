package com.akshat.orbyte.orbyte.Controller;

import com.akshat.orbyte.orbyte.Services.RunService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class RunController {

    private final RunService runService;

    // Spring passes RunService in here
    public RunController(RunService runService) {
        this.runService = runService;
    }

    private record RunRequest(String language, String code) {}

    @PostMapping("/api/run")
    public RunService.RunResponse run(@RequestBody RunRequest runRequest) throws Exception {
        return runService.runLangs(runRequest.language(),runRequest.code());
    }
}