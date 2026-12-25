-- Guests see only the places the manager chose: additions become adopted places. The
-- filters follow from the places now, and there is nothing left to hide.
UPDATE module_content
SET content = (content - 'additions' - 'categories' - 'hiddenPlaces')
    || jsonb_build_object('adoptedPlaces', coalesce(content -> 'additions', '[]'::jsonb))
WHERE menu_item_key = 'umgebung';
