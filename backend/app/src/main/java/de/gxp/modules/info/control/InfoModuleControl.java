package de.gxp.modules.info.control;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import de.gxp.api.model.InfoModuleContentDto;
import de.gxp.api.model.InfoModuleRowDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.HomeCard;
import de.gxp.modulespi.HomeModule;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.ModuleTexts;
import de.gxp.modulespi.SectionModule;
import jakarta.enterprise.context.ApplicationScoped;

/** Control: the {@code info} module, a list of label/value rows. */
@ApplicationScoped
public class InfoModuleControl implements SectionModule<InfoModuleContentDto>, HomeModule {

    private static final int MAX_TEXT_LENGTH = 240;

    private final ModuleContentStore store;
    private final ModuleTexts texts;

    InfoModuleControl(ModuleContentStore store, ModuleTexts texts) {
        this.store = store;
        this.texts = texts;
    }

    @Override
    public String key() {
        return "info";
    }

    @Override
    public Class<InfoModuleContentDto> contentClass() {
        return InfoModuleContentDto.class;
    }

    @Override
    public int schemaVersion() {
        return 1;
    }

    @Override
    public Object guestView(InfoModuleContentDto content, ModuleContext context) {
        if (content.getRows().isEmpty()) {
            return null;
        }
        return new InfoModuleContentDto().rows(content.getRows().stream()
                .map(row -> new InfoModuleRowDto()
                        .label(context.resolve(row.getLabel()))
                        .value(context.resolve(row.getValue())))
                .toList());
    }

    @Override
    public List<HomeCard> cards() {
        return List.of(new HomeCard("check-out", "phosphorKey",
                Map.of("de", "Check-out", "en", "Check-out"),
                Map.of("de", "Bis {stay.checkOut|time} Uhr am Abreisetag",
                        "en", "By {stay.checkOut|time} on departure day")));
    }

    public InfoModuleContentDto get() {
        return store.read(this).orElseGet(InfoModuleContentDto::new);
    }

    public InfoModuleContentDto replace(InfoModuleContentDto content, String ifMatch) {
        validate(content.getRows());
        store.write(this, content, ifMatch);
        return content;
    }

    /** The row count is bounded by the contract; map values and null rows are not. */
    private void validate(List<InfoModuleRowDto> rows) {
        Map<String, Map<String, String>> fields = new LinkedHashMap<>();
        for (int i = 0; i < rows.size(); i++) {
            InfoModuleRowDto row = rows.get(i);
            if (row == null) {
                throw ApiErrors.badRequest("validation-failed", "rows[" + i + "] is null");
            }
            fields.put("rows[" + i + "].label", row.getLabel());
            fields.put("rows[" + i + "].value", row.getValue());
        }
        texts.requireValid(fields, MAX_TEXT_LENGTH);
    }
}
