ALTER TABLE games
DROP COLUMN skeech_occurred;

ALTER TABLE games
ADD COLUMN skeeches integer NOT NULL DEFAULT 0;