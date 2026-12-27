package de.gxp.factoryreset.boundary;

import org.jboss.resteasy.reactive.ResponseStatus;

import de.gxp.api.ManagerFactoryResetApi;
import de.gxp.api.model.FactoryResetDto;
import de.gxp.api.model.PasswordConfirmationRequest;
import de.gxp.factoryreset.control.FactoryResetControl;
import jakarta.annotation.security.RolesAllowed;

@RolesAllowed("admin")
public class FactoryResetResource implements ManagerFactoryResetApi {

    private final FactoryResetControl factoryResetControl;

    FactoryResetResource(FactoryResetControl factoryResetControl) {
        this.factoryResetControl = factoryResetControl;
    }

    @Override
    public FactoryResetDto getFactoryReset() {
        return factoryResetControl.state();
    }

    @Override
    @ResponseStatus(202)
    public FactoryResetDto requestFactoryReset(PasswordConfirmationRequest passwordConfirmationRequest) {
        return factoryResetControl.request(passwordConfirmationRequest);
    }

    @Override
    public void dismissFactoryReset() {
        factoryResetControl.dismiss();
    }
}
