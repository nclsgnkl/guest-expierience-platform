package de.gxp.modules.umgebung.control;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import de.gxp.api.model.UmgebungAdditionDto;
import de.gxp.api.model.UmgebungBenefitDto;
import de.gxp.api.model.UmgebungExtrasDto;
import de.gxp.api.model.UmgebungModuleContentDto;
import de.gxp.api.model.UmgebungOwnPlaceDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.ModuleTexts;

/**
 * What the contract cannot express about the content: it bounds lengths, ranges
 * and patterns. Messages name fields, never what they hold.
 */
final class ContentRules {

    private static final List<UmgebungModuleContentDto.CategoriesEnum> DEFAULT_CATEGORIES = Stream
            .of("restaurants", "cafes", "sights", "nature", "shopping", "family")
            .map(UmgebungModuleContentDto.CategoriesEnum::fromValue).toList();
    private static final int MAX_PLACES = 100;
    private static final int MAX_SIGNATURE = 60;
    private static final int MAX_NOTE = 500;
    private static final int MAX_OFFER = 60;
    private static final int MAX_REDEMPTION = 120;
    private static final Pattern LINE_BREAK = Pattern.compile("\\R");

    /** Collected by their length, because each check asks the property for its main language. */
    private final Map<Integer, Map<String, Map<String, String>>> texts = new HashMap<>();

    private ContentRules() {
    }

    /** Fills in what was left out. */
    static UmgebungModuleContentDto complete(UmgebungModuleContentDto content) {
        if (content.getCategories() == null) {
            content.setCategories(new ArrayList<>(DEFAULT_CATEGORIES));
        }
        content.setSignature(orEmpty(content.getSignature()));
        content.setAdditions(orEmpty(content.getAdditions()));
        content.setOwnPlaces(orEmpty(content.getOwnPlaces()));
        content.setHiddenPlaces(new ArrayList<>(new LinkedHashSet<>(orEmpty(content.getHiddenPlaces()))));
        content.setAutomaticUpdates(!Boolean.FALSE.equals(content.getAutomaticUpdates()));
        for (UmgebungAdditionDto addition : content.getAdditions()) {
            if (addition != null) {
                complete(addition.getExtras());
            }
        }
        for (UmgebungOwnPlaceDto own : content.getOwnPlaces()) {
            if (own != null) {
                own.setExtras(own.getExtras() == null ? new UmgebungExtrasDto() : own.getExtras());
                complete(own.getExtras());
                own.setName(own.getName().strip());
                if (own.getId() == null) {
                    own.setId("own/" + UUID.randomUUID());
                }
            }
        }
        return content;
    }

    private static void complete(UmgebungExtrasDto extras) {
        extras.setNote(orEmpty(extras.getNote()));
        extras.setImages(orEmpty(extras.getImages()));
        extras.setRecommended(Boolean.TRUE.equals(extras.getRecommended()));
        extras.setPartner(Boolean.TRUE.equals(extras.getPartner()));
    }

    private static <T> List<T> orEmpty(List<T> list) {
        return list == null ? new ArrayList<>() : list;
    }

    private static Map<String, String> orEmpty(Map<String, String> texts) {
        return texts == null ? new HashMap<>() : texts;
    }

    /** Answers {@code 400} unless the {@link #complete completed} content can be stored. */
    static void validate(UmgebungModuleContentDto content, ModuleTexts moduleTexts) {
        new ContentRules().check(content, moduleTexts);
    }

    private void check(UmgebungModuleContentDto content, ModuleTexts moduleTexts) {
        requireEach("categories", content.getCategories());
        if (content.getHiddenPlaces().contains(null)) {
            throw invalid("hiddenPlaces must not contain null");
        }
        requireEach("additions.place", content.getAdditions().stream()
                .map(addition -> addition == null ? null : addition.getPlace()).toList());
        requireEach("ownPlaces.id", content.getOwnPlaces().stream().map(own -> own == null ? null : own.getId())
                .toList());
        if (content.getAdditions().size() + content.getOwnPlaces().size() > MAX_PLACES) {
            throw invalid("additions and ownPlaces hold at most " + MAX_PLACES + " places together");
        }
        line("signature", content.getSignature(), MAX_SIGNATURE);
        for (int i = 0; i < content.getAdditions().size(); i++) {
            check("additions[" + i + "].extras", content.getAdditions().get(i).getExtras());
        }
        for (int i = 0; i < content.getOwnPlaces().size(); i++) {
            UmgebungOwnPlaceDto own = content.getOwnPlaces().get(i);
            String field = "ownPlaces[" + i + "]";
            requireLine(field + ".name", own.getName());
            if (own.getAddress() != null) {
                requireLine(field + ".address", own.getAddress());
            }
            check(field + ".extras", own.getExtras());
        }
        texts.forEach((maxLength, fields) -> moduleTexts.requireValid(fields, maxLength));
    }

    private void check(String field, UmgebungExtrasDto extras) {
        requireEach(field + ".images", extras.getImages());
        text(field + ".note", extras.getNote(), MAX_NOTE);
        if (extras.getLink() != null) {
            requireLink(field + ".link", extras.getLink());
        }
        UmgebungBenefitDto benefit = extras.getBenefit();
        if (benefit != null) {
            if (orEmpty(benefit.getOffer()).isEmpty() || orEmpty(benefit.getRedemption()).isEmpty()) {
                throw invalid(field + ".benefit needs both offer and redemption");
            }
            line(field + ".benefit.offer", benefit.getOffer(), MAX_OFFER);
            line(field + ".benefit.redemption", benefit.getRedemption(), MAX_REDEMPTION);
        }
    }

    /** An empty one is none. */
    private void text(String field, Map<String, String> languages, int maxLength) {
        if (!languages.isEmpty()) {
            texts.computeIfAbsent(maxLength, length -> new LinkedHashMap<>()).put(field, languages);
        }
    }

    private void line(String field, Map<String, String> languages, int maxLength) {
        text(field, languages, maxLength);
        languages.forEach((language, text) -> {
            if (text != null && LINE_BREAK.matcher(text).find()) {
                throw ApiErrors.badRequest("invalid-text", field + " must be a single line without line breaks");
            }
        });
    }

    private static void requireEach(String field, List<?> values) {
        if (values.contains(null)) {
            throw invalid(field + " must not be null");
        }
        if (new HashSet<>(values).size() < values.size()) {
            throw invalid(field + " must not hold the same twice");
        }
    }

    private static void requireLine(String field, String value) {
        if (value.isBlank() || !Place.printable(value)) {
            throw ApiErrors.badRequest("invalid-text",
                    field + " must be a single line, not blank and without control characters");
        }
    }

    private static void requireLink(String field, String link) {
        requireLine(field, link);
        try {
            URI uri = new URI(link);
            // no host but an authority: one with an umlaut
            if ("https".equalsIgnoreCase(uri.getScheme()) && uri.getRawAuthority() != null
                    && uri.getRawAuthority().indexOf('@') < 0) {
                return;
            }
        } catch (URISyntaxException e) {
            // the message would quote the link
        }
        throw invalid(field + " must be an https address");
    }

    static RuntimeException invalid(String message) {
        return ApiErrors.badRequest("validation-failed", message);
    }
}
