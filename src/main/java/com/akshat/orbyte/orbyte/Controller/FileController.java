package com.akshat.orbyte.orbyte.Controller;

import com.akshat.orbyte.orbyte.Entity.CodeFile;
import com.akshat.orbyte.orbyte.Repo.CodeRepository;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.List;

@RestController
@RequestMapping("/api/files")
public class FileController {

    private final CodeRepository files;

    public FileController(CodeRepository files) {
        this.files = files;
    }

    record FileRequest(String name, String language, String content) {}

    @GetMapping
    public List<CodeFile> list() {
        return files.findAll();
    }

    @PostMapping
    public CodeFile create(@RequestBody FileRequest req) {
        return save(new CodeFile(), req);
    }

    @PutMapping("/{id}")
    public CodeFile update(@PathVariable Long id, @RequestBody FileRequest req) {
        var file = files.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return save(file, req);
    }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable Long id) {
        files.deleteById(id);
    }

    private CodeFile save(CodeFile file, FileRequest req) {
        file.setName(req.name());
        file.setLanguage(req.language());
        file.setContent(req.content());
        return files.save(file);
    }
}