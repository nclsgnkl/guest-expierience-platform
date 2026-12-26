package de.gxp.modulespi;

/**
 * A section's content type: one bean per module, discovered by the module host.
 *
 * @param <C> the stored content, serialized as one JSON object
 */
public interface SectionModule<C> {

    /** Names the module and its menu entry: the catalogue key. */
    String key();

    Class<C> contentClass();

    /** Version of the stored shape; content written with another one is not read. */
    int schemaVersion();

    /**
     * What the guest's kiosk receives, or {@code null} when there is nothing to show. Whether
     * there is depends on the content alone, not on the room or stay.
     */
    Object guestView(C content, ModuleContext context);
}
