import { MigrationInterface, QueryRunner } from "typeorm";

export class KnowledgeIngestion1796561266597 implements MigrationInterface {
    name = 'KnowledgeIngestion1796561266597'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "media_assets" ADD "page_count" integer`);
        await queryRunner.query(`ALTER TABLE "task_steps" ADD "required_objects" jsonb NOT NULL DEFAULT '[]'`);
        await queryRunner.query(`ALTER TABLE "task_steps" ADD "required_tools" jsonb NOT NULL DEFAULT '[]'`);
        await queryRunner.query(`ALTER TABLE "task_steps" ADD "verification_criteria" jsonb NOT NULL DEFAULT '[]'`);
        await queryRunner.query(`ALTER TABLE "task_steps" ADD "manual_checks" jsonb NOT NULL DEFAULT '[]'`);
        await queryRunner.query(`ALTER TABLE "task_steps" ADD "common_mistakes" jsonb NOT NULL DEFAULT '[]'`);
        await queryRunner.query(`ALTER TABLE "task_steps" ADD "reference_page" integer`);
        await queryRunner.query(`ALTER TABLE "task_steps" ADD "depends_on" jsonb NOT NULL DEFAULT '[]'`);
        await queryRunner.query(`ALTER TABLE "tasks" ADD "source_media_id" uuid`);
        await queryRunner.query(`ALTER TABLE "tasks" ADD "ingestion" jsonb`);
        await queryRunner.query(`ALTER TYPE "public"."media_kind" ADD VALUE 'pdf'`);
        await queryRunner.query(`ALTER TABLE "tasks" ADD CONSTRAINT "FK_555d9f8f041585ee0575f2c685e" FOREIGN KEY ("source_media_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "tasks" DROP CONSTRAINT "FK_555d9f8f041585ee0575f2c685e"`);
        await queryRunner.query(`CREATE TYPE "public"."media_kind_old" AS ENUM('image', 'video')`);
        await queryRunner.query(`ALTER TABLE "media_assets" ALTER COLUMN "kind" TYPE "public"."media_kind_old" USING "kind"::"text"::"public"."media_kind_old"`);
        await queryRunner.query(`DROP TYPE "public"."media_kind"`);
        await queryRunner.query(`ALTER TYPE "public"."media_kind_old" RENAME TO "media_kind"`);
        await queryRunner.query(`ALTER TABLE "tasks" DROP COLUMN "ingestion"`);
        await queryRunner.query(`ALTER TABLE "tasks" DROP COLUMN "source_media_id"`);
        await queryRunner.query(`ALTER TABLE "task_steps" DROP COLUMN "depends_on"`);
        await queryRunner.query(`ALTER TABLE "task_steps" DROP COLUMN "reference_page"`);
        await queryRunner.query(`ALTER TABLE "task_steps" DROP COLUMN "common_mistakes"`);
        await queryRunner.query(`ALTER TABLE "task_steps" DROP COLUMN "manual_checks"`);
        await queryRunner.query(`ALTER TABLE "task_steps" DROP COLUMN "verification_criteria"`);
        await queryRunner.query(`ALTER TABLE "task_steps" DROP COLUMN "required_tools"`);
        await queryRunner.query(`ALTER TABLE "task_steps" DROP COLUMN "required_objects"`);
        await queryRunner.query(`ALTER TABLE "media_assets" DROP COLUMN "page_count"`);
    }

}
