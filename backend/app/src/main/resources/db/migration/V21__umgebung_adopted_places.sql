-- Guests see only the places the manager chose: additions become adopted places, except
-- the hidden ones, which guests did not see either. The filters follow from the places
-- now, and there is nothing left to hide.
UPDATE module_content
SET content = (content - 'additions' - 'categories' - 'hiddenPlaces')
    || jsonb_build_object('adoptedPlaces', coalesce(
        (SELECT jsonb_agg(addition ORDER BY position)
         FROM jsonb_array_elements(content -> 'additions') WITH ORDINALITY AS one (addition, position)
         WHERE NOT coalesce(content -> 'hiddenPlaces' @> (addition -> 'place'), false)),
        '[]'::jsonb))
WHERE menu_item_key = 'umgebung';

-- The images of those left out can be deleted again.
DELETE FROM module_image
USING module_content
WHERE module_content.menu_item_key = 'umgebung'
  AND module_image.menu_item_key = 'umgebung'
  AND NOT jsonb_path_exists(content, '$.*[*].extras.images[*] ? (@ == $id)', jsonb_build_object('id', asset_id));
