package io.opsradar.repo;

import io.opsradar.domain.SloDefinitionEntity;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SloDefinitionRepository extends JpaRepository<SloDefinitionEntity, Long> {
    List<SloDefinitionEntity> findAllByOrderByIdAsc();
}
