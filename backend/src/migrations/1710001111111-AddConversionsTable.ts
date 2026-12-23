import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddConversionsTable1710001111111 implements MigrationInterface {
  name = 'AddConversionsTable1710001111111';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "conversions" (
        "id" SERIAL NOT NULL,
        "originalName" character varying NOT NULL,
        "sourceMime" character varying,
        "targetFormat" character varying NOT NULL,
        "mode" character varying NOT NULL DEFAULT 'free',
        "sizeBytes" bigint,
        "durationMs" integer,
        "success" boolean NOT NULL DEFAULT true,
        "failureReason" text,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "userId" integer,
        CONSTRAINT "PK_conversions_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_conversions_user" FOREIGN KEY ("userId")
          REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "conversions"`);
  }
}
