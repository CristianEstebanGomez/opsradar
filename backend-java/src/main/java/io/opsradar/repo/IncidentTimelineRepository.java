package io.opsradar.repo;

import io.opsradar.domain.IncidentTimelineEntity;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface IncidentTimelineRepository extends JpaRepository<IncidentTimelineEntity, Long> {
    List<IncidentTimelineEntity> findByIncidentIdOrderByCreatedAtAsc(Long incidentId);
    List<IncidentTimelineEntity> findByIncidentIdInOrderByCreatedAtAsc(List<Long> incidentIds);
}
