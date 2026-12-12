package io.opsradar.web;

import io.opsradar.service.AvailabilityMonitor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class AvailabilityController {
    private final AvailabilityMonitor monitor;

    public AvailabilityController(AvailabilityMonitor monitor) {
        this.monitor = monitor;
    }

    // The topology path is already allowed through the public edge. Its default response stays unchanged.
    @GetMapping(path = "/api/v1/topology", params = "view=availability")
    public AvailabilityMonitor.Snapshot availability() {
        return monitor.snapshot();
    }
}
