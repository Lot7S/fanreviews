exports.up = (pgm) => pgm.sql(`
CREATE TABLE fanreviewz.rate_limits (
 bucket text NOT NULL,
 key text NOT NULL,
 hits integer NOT NULL CHECK(hits >= 0),
 reset_at timestamptz NOT NULL,
 PRIMARY KEY(bucket,key)
);
CREATE INDEX rate_limits_expiry ON fanreviewz.rate_limits(reset_at);
`);
exports.down = (pgm) => pgm.sql('DROP TABLE fanreviewz.rate_limits');
