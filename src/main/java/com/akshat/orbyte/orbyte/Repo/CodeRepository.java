package com.akshat.orbyte.orbyte.Repo;

import com.akshat.orbyte.orbyte.Entity.CodeFile;
import org.springframework.data.jpa.repository.JpaRepository;

public interface CodeRepository extends JpaRepository<CodeFile,Long> {
}
