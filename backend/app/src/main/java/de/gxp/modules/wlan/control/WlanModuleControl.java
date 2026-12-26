package de.gxp.modules.wlan.control;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import de.gxp.api.model.WlanModuleContentDto;
import de.gxp.infrastructure.http.ApiErrors;
import de.gxp.modulespi.HomeCard;
import de.gxp.modulespi.HomeModule;
import de.gxp.modulespi.ModuleContentStore;
import de.gxp.modulespi.ModuleContext;
import de.gxp.modulespi.ModuleTexts;
import de.gxp.modulespi.SectionModule;
import jakarta.enterprise.context.ApplicationScoped;

/**
 * Control: the {@code wlan} module, the property's guest WiFi. Network name and
 * password are kept exactly as sent; no message here ever quotes them.
 */
@ApplicationScoped
public class WlanModuleControl implements SectionModule<WlanModuleContentDto>, HomeModule {

    private static final int MAX_SSID_BYTES = 32;
    private static final int MAX_PASSWORD_BYTES = 63;
    private static final int MAX_NOTE_LENGTH = 240;
    private static final Pattern LINE_BREAK = Pattern.compile("\\R");

    private final ModuleContentStore store;
    private final ModuleTexts texts;

    WlanModuleControl(ModuleContentStore store, ModuleTexts texts) {
        this.store = store;
        this.texts = texts;
    }

    @Override
    public String key() {
        return "wlan";
    }

    @Override
    public Class<WlanModuleContentDto> contentClass() {
        return WlanModuleContentDto.class;
    }

    @Override
    public int schemaVersion() {
        return 1;
    }

    @Override
    public Object guestView(WlanModuleContentDto content, ModuleContext context) {
        Map<String, String> note = content.getNote();
        return new WlanModuleContentDto()
                .ssid(content.getSsid())
                .security(content.getSecurity())
                .password(content.getPassword())
                .hidden(content.getHidden())
                .note(note.isEmpty() ? note : context.resolve(note));
    }

    @Override
    public List<HomeCard> cards() {
        return List.of(new HomeCard("guest-wifi", "phosphorWifiHigh",
                Map.of("de", "Gäste-WLAN", "en", "Guest Wi-Fi"),
                Map.of("de", "Per QR-Code verbinden", "en", "Connect by QR code")));
    }

    public WlanModuleContentDto get() {
        return store.read(this).orElseThrow(() -> ApiErrors.notFound("module-content-missing",
                "No content is stored for 'wlan' yet"));
    }

    public WlanModuleContentDto replace(WlanModuleContentDto content, String ifMatch) {
        if (content.getNote() == null) {
            content.setNote(new HashMap<>());
        }
        validate(content);
        store.write(this, content, ifMatch);
        return content;
    }

    /** The contract bounds the lengths in characters; what it cannot express is checked here. */
    private void validate(WlanModuleContentDto content) {
        String ssid = content.getSsid();
        if (ssid.getBytes(StandardCharsets.UTF_8).length > MAX_SSID_BYTES) {
            throw ApiErrors.badRequest("validation-failed",
                    "ssid must take 1 to " + MAX_SSID_BYTES + " bytes in UTF-8");
        }
        requireNoNul("ssid", ssid);

        String password = content.getPassword();
        boolean open = content.getSecurity() == WlanModuleContentDto.SecurityEnum.OPEN;
        if (open && password != null) {
            throw ApiErrors.badRequest("validation-failed", "password must be absent for an open network");
        }
        if (!open && password == null) {
            throw ApiErrors.badRequest("validation-failed", "password is required for a WPA network");
        }
        if (password != null) {
            if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
                throw ApiErrors.badRequest("validation-failed",
                        "password must take at most " + MAX_PASSWORD_BYTES + " bytes in UTF-8");
            }
            requireNoNul("password", password);
        }

        validateNote(content.getNote());
    }

    private void validateNote(Map<String, String> note) {
        if (note.isEmpty()) {
            return;
        }
        texts.requireValid(Map.of("note", note), MAX_NOTE_LENGTH);
        note.forEach((language, text) -> {
            if (LINE_BREAK.matcher(text).find()) {
                throw ApiErrors.badRequest("invalid-text",
                        "note." + language + " must be a single line without line breaks");
            }
        });
    }

    /** PostgreSQL's jsonb cannot hold U+0000. */
    private static void requireNoNul(String field, String value) {
        if (value.indexOf('\0') >= 0) {
            throw ApiErrors.badRequest("invalid-text", field + " must not contain the character U+0000");
        }
    }
}
