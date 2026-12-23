-- "Tipo de cadastro" do cliente pessoa física (residencial, comercial, rural, industrial, poder público).
CREATE TYPE "client_registration_type" AS ENUM ('residencial', 'comercial', 'rural', 'industrial', 'poder_publico');

ALTER TABLE "clients" ADD COLUMN "registration_type" "client_registration_type";

-- Pessoa jurídica não tem tipo de cadastro.
ALTER TABLE "clients" ADD CONSTRAINT "clients_registration_type_pf_check" CHECK ("registration_type" IS NULL OR "person_type" = 'pf');
