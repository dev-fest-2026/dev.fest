import { MigrationInterface, QueryRunner } from "typeorm";

export class VersionSourceManual1796615965738 implements MigrationInterface {
    name = 'VersionSourceManual1796615965738'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "task_versions" ADD "source_media_id" uuid`);
        // Best effort for versions published before this column: the task's current manual.
        await queryRunner.query(`UPDATE "task_versions" v SET "source_media_id" = t."source_media_id" FROM "tasks" t WHERE t."id" = v."task_id"`);
        await queryRunner.query(`ALTER TABLE "task_versions" ADD CONSTRAINT "FK_e27cb266763c8aed6f999faa5f2" FOREIGN KEY ("source_media_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "task_versions" DROP CONSTRAINT "FK_e27cb266763c8aed6f999faa5f2"`);
        await queryRunner.query(`ALTER TABLE "task_versions" DROP COLUMN "source_media_id"`);
    }

}
