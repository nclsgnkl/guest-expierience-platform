-- Guests can follow the operating system wherever they choose between light and dark.
-- The default and what guests already chose stay.
INSERT INTO property_appearance_option (property_id, mode, icon, sort_index)
SELECT property_id, 'system', 'phosphorCircleHalf', max(sort_index) + 1
FROM property_appearance_option
GROUP BY property_id
HAVING array_agg(mode) @> ARRAY['light', 'dark'] AND NOT array_agg(mode) @> ARRAY['system'];
