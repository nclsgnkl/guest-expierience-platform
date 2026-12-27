package de.gxp.onboarding.control;

import de.gxp.onboarding.entity.Onboarding;
import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;

@ApplicationScoped
class OnboardingRepository implements PanacheRepositoryBase<Onboarding, Short> {

    Onboarding theRow() {
        return findById(Onboarding.ID);
    }

    void replace(String state, String stepsJson) {
        getEntityManager()
                .createNativeQuery("update onboarding set state = :state, steps = cast(:steps as jsonb) where id = :id")
                .setParameter("state", state)
                .setParameter("steps", stepsJson)
                .setParameter("id", Onboarding.ID)
                .executeUpdate();
    }
}
