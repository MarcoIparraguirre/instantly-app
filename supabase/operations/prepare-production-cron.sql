-- Run on the production scheduler database before configuring Vercel.
DO $prepare$
BEGIN
  IF NOT EXISTS (SELECT FROM vault.secrets WHERE name = 'sendipides_production_scheduler') THEN
    PERFORM vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'sendipides_production_scheduler',
      'Credencial exclusiva del programador de producción de Sendípides'
    );
  END IF;
END;
$prepare$;

SELECT encode(extensions.digest(decrypted_secret, 'sha256'), 'hex') AS verifier
FROM vault.decrypted_secrets WHERE name = 'sendipides_production_scheduler';
