package de.gxp.modules.info.control;

import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import de.gxp.api.model.InfoModuleContentDto;
import de.gxp.api.model.InfoModuleRowDto;
import de.gxp.api.model.InfoModuleTopicDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.HomeCard;
import de.gxp.modulespi.HomeModule;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.ModuleTexts;
import de.gxp.modulespi.SectionModule;
import jakarta.enterprise.context.ApplicationScoped;

/** Control: the {@code info} module, a list of topics. */
@ApplicationScoped
public class InfoModuleControl implements SectionModule<InfoModuleContentDto>, HomeModule {

    private static final int MAX_TITLE_LENGTH = 40;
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
        return 2;
    }

    @Override
    public Object guestView(InfoModuleContentDto content, ModuleContext context) {
        if (content.getTopics().isEmpty()) {
            return null;
        }
        return new InfoModuleContentDto().topics(content.getTopics().stream()
                .map(topic -> resolve(topic, context))
                .toList());
    }

    private static InfoModuleTopicDto resolve(InfoModuleTopicDto topic, ModuleContext context) {
        return new InfoModuleTopicDto()
                .id(topic.getId())
                .title(context.resolve(topic.getTitle()))
                .lede(hasLede(topic) ? context.resolve(topic.getLede()) : new HashMap<>())
                .rows(topic.getRows().stream()
                        .map(row -> new InfoModuleRowDto()
                                .label(context.resolve(row.getLabel()))
                                .value(context.resolve(row.getValue()))
                                .style(row.getStyle()))
                        .toList())
                .links(topic.getLinks());
    }

    private static boolean hasLede(InfoModuleTopicDto topic) {
        return topic.getLede() != null && !topic.getLede().isEmpty();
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
        validate(content.getTopics());
        store.write(this, content, ifMatch);
        return content;
    }

    /** The list sizes are bounded by the contract; map values and null items are not. */
    private void validate(List<InfoModuleTopicDto> topics) {
        Map<String, Map<String, String>> titles = new LinkedHashMap<>();
        Map<String, Map<String, String>> fields = new LinkedHashMap<>();
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < topics.size(); i++) {
            String topicPath = "topics[" + i + "]";
            InfoModuleTopicDto topic = requirePresent(topics.get(i), topicPath);
            if (!ids.add(topic.getId())) {
                throw invalid(topicPath + ".id is used twice");
            }
            titles.put(topicPath + ".title", topic.getTitle());
            if (hasLede(topic)) {
                fields.put(topicPath + ".lede", topic.getLede());
            } else if (topic.getRows().isEmpty()) {
                throw invalid(topicPath + " needs a lede or a row");
            }
            for (int j = 0; j < topic.getRows().size(); j++) {
                String rowPath = topicPath + ".rows[" + j + "]";
                InfoModuleRowDto row = requirePresent(topic.getRows().get(j), rowPath);
                fields.put(rowPath + ".label", row.getLabel());
                fields.put(rowPath + ".value", row.getValue());
            }
            Set<InfoModuleTopicDto.LinksEnum> links = new HashSet<>();
            for (InfoModuleTopicDto.LinksEnum link : topic.getLinks()) {
                if (!links.add(requirePresent(link, topicPath + ".links"))) {
                    throw invalid(topicPath + ".links names a section twice");
                }
            }
        }
        texts.requireValid(titles, MAX_TITLE_LENGTH);
        texts.requireValid(fields, MAX_TEXT_LENGTH);
    }

    private static <T> T requirePresent(T item, String path) {
        if (item == null) {
            throw invalid(path + " holds null");
        }
        return item;
    }

    private static RuntimeException invalid(String message) {
        return ApiErrors.badRequest("validation-failed", message);
    }
}
