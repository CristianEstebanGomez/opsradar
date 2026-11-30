package io.opsradar.web;

import io.opsradar.client.OpsEngineClient;
import io.opsradar.dto.ApiDtos.IncidentView;
import io.opsradar.dto.ApiDtos.SloDefinitionView;
import io.opsradar.dto.ApiDtos.TimelineEventView;
import io.opsradar.dto.EngineDtos.TopologySnapshotResponse;
import io.opsradar.service.IncidentService;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.graphql.data.method.annotation.Argument;
import org.springframework.graphql.data.method.annotation.BatchMapping;
import org.springframework.graphql.data.method.annotation.QueryMapping;
import org.springframework.stereotype.Controller;

@Controller
public class GraphQlOpsController {

    private final OpsEngineClient engineClient;
    private final IncidentService incidentService;

    public GraphQlOpsController(OpsEngineClient engineClient, IncidentService incidentService) {
        this.engineClient = engineClient;
        this.incidentService = incidentService;
    }

    @QueryMapping
    public List<SloDefinitionView> slos() {
        return incidentService.listSlos();
    }

    @QueryMapping
    public List<IncidentView> incidents(@Argument String status) {
        return incidentService.listIncidents(status);
    }

    @QueryMapping
    public TopologySnapshotResponse topology() {
        return engineClient.getTopology();
    }

    @BatchMapping(typeName = "IncidentView", field = "timelineEvents")
    public Map<IncidentView, List<TimelineEventView>> timelineEvents(List<IncidentView> incidents) {
        Map<IncidentView, List<TimelineEventView>> out = new HashMap<>();
        if (incidents == null || incidents.isEmpty()) {
            return out;
        }
        List<Long> ids = incidents.stream().map(IncidentView::id).toList();
        Map<Long, List<TimelineEventView>> grouped = incidentService.batchTimelineByIncidentIds(ids);
        for (IncidentView inc : incidents) {
            out.put(inc, grouped.getOrDefault(inc.id(), List.of()));
        }
        return out;
    }
}
