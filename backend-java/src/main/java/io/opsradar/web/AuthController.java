package io.opsradar.web;

import io.opsradar.dto.ApiDtos.DemoTokenResponse;
import io.opsradar.security.JwtService;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    private final JwtService jwtService;

    public AuthController(JwtService jwtService) {
        this.jwtService = jwtService;
    }

    @PostMapping("/demo-token")
    public DemoTokenResponse demoToken() {
        String user = "sre-commander";
        String role = "COMMANDER";
        return new DemoTokenResponse(
                jwtService.issueDemoToken(user, role),
                user,
                role,
                jwtService.expiresInSeconds()
        );
    }
}
