package io.opsradar.repo;

import io.opsradar.domain.OtlpIngestAuditEntity;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface OtlpIngestAuditRepository extends JpaRepository<OtlpIngestAuditEntity, Long> {
    List<OtlpIngestAuditEntity> findTop20ByOrderByIngestedAtDesc();
}
