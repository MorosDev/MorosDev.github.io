-- Donde se guardan los recortes y cuántos van en el mes.
CREATE TABLE IF NOT EXISTS recortes (clave TEXT PRIMARY KEY, foto BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS cuenta (mes TEXT PRIMARY KEY, van INTEGER NOT NULL);
