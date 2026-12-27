package de.gxp.onboarding.control;

import java.util.Map;
import java.util.regex.Pattern;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import de.gxp.api.model.OnboardingDto;
import de.gxp.api.model.OnboardingState;
import de.gxp.api.model.OnboardingStepState;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.onboarding.entity.Onboarding;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.transaction.Transactional;

/** How far the guided setup has got. Which steps there are, only the manager app knows. */
@ApplicationScoped
public class OnboardingControl {

    private static final Pattern STEP_KEY = Pattern.compile("[a-z0-9][a-z0-9-]{0,63}");
    private static final TypeReference<Map<String, OnboardingStepState>> STEPS = new TypeReference<>() {
    };

    private final OnboardingRepository repository;
    private final ObjectMapper mapper;

    OnboardingControl(OnboardingRepository repository, ObjectMapper mapper) {
        this.repository = repository;
        this.mapper = mapper;
    }

    @Transactional
    public OnboardingDto get() {
        Onboarding row = repository.theRow();
        try {
            return new OnboardingDto()
                    .state(OnboardingState.fromValue(row.state))
                    .steps(mapper.readValue(row.steps, STEPS));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("stored onboarding steps are not readable", e);
        }
    }

    /** Not audited: it is no change of the configuration. */
    @Transactional
    public OnboardingDto saveProgress(OnboardingDto dto) {
        validate(dto.getSteps());
        try {
            repository.replace(dto.getState().toString(), mapper.writeValueAsString(dto.getSteps()));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("onboarding steps are not serializable", e);
        }
        return dto;
    }

    private static void validate(Map<String, OnboardingStepState> steps) {
        for (Map.Entry<String, OnboardingStepState> step : steps.entrySet()) {
            if (!STEP_KEY.matcher(step.getKey()).matches()) {
                throw ApiErrors.badField("steps", "invalid-step-key",
                        "A step key has 1 to 64 lowercase letters, digits and hyphens and does not start with a hyphen");
            }
            if (step.getValue() == null) {
                throw ApiErrors.badField("steps", "invalid-step-state", "A step is done or skipped");
            }
        }
    }
}
