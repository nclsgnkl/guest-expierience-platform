package de.gxp.onboarding.boundary;

import de.gxp.api.ManagerOnboardingApi;
import de.gxp.api.model.OnboardingDto;
import de.gxp.onboarding.control.OnboardingControl;
import jakarta.annotation.security.RolesAllowed;

@RolesAllowed("admin")
public class OnboardingResource implements ManagerOnboardingApi {

    private final OnboardingControl onboardingControl;

    OnboardingResource(OnboardingControl onboardingControl) {
        this.onboardingControl = onboardingControl;
    }

    @Override
    public OnboardingDto getOnboarding() {
        return onboardingControl.get();
    }

    @Override
    public OnboardingDto updateOnboarding(OnboardingDto onboardingDto) {
        return onboardingControl.saveProgress(onboardingDto);
    }
}
