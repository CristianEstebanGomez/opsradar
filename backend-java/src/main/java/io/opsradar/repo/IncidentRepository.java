package io.opsradar.repo;

import io.opsradar.domain.IncidentEntity;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface IncidentRepository extends JpaRepository<IncidentEntity, Long> {
    List<IncidentEntity> findAllByOrderByOpenedAtDesc();
    List<IncidentEntity> findByStatusOrderByOpenedAtDesc(String status);
}
