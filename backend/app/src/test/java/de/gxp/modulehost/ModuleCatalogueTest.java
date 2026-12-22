package de.gxp.modulehost;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;

import org.junit.jupiter.api.Test;

import de.gxp.api.model.MenuItemDefinitionDto;
import de.gxp.menu.control.MenuControl;
import de.gxp.modulespi.SectionModule;
import io.quarkus.arc.All;
import io.quarkus.test.junit.QuarkusTest;
import jakarta.inject.Inject;

@QuarkusTest
class ModuleCatalogueTest {

    @Inject
    @All
    List<SectionModule<?>> modules;

    @Inject
    MenuControl menuControl;

    /** A module without its menu entry could never be shown, and its content could not be stored. */
    @Test
    void everyModuleKeyNamesAMenuEntry() {
        List<String> catalogue = menuControl.getCatalogue().stream().map(MenuItemDefinitionDto::getKey).toList();
        assertFalse(modules.isEmpty(), "no module was discovered");
        for (SectionModule<?> module : modules) {
            assertTrue(catalogue.contains(module.key()), module.key() + " is not in the menu catalogue");
        }
    }
}
