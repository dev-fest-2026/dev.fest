import { MigrationInterface, QueryRunner } from "typeorm";

export class TaskVersions1796613342169 implements MigrationInterface {
    name = 'TaskVersions1796613342169'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "step_submissions" DROP CONSTRAINT "FK_b5552bc5dec7f8c61196715a749"`);
        await queryRunner.query(`ALTER TABLE "attempts" DROP CONSTRAINT "FK_f9c95c354e34844122b02750813"`);
        await queryRunner.query(`CREATE TABLE "task_versions" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "task_id" uuid NOT NULL, "version" integer NOT NULL, "title" character varying(200) NOT NULL, "description" text NOT NULL DEFAULT '', "steps" jsonb NOT NULL, "published_by" uuid, "published_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_804e90abf56dff682203274c801" UNIQUE ("task_id", "version"), CONSTRAINT "PK_66ea8304aab1f37b3c26f02a9e1" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "attempts" ADD "task_version_id" uuid`);
        // Backfill: v1 = the current steps of every published task and every task with attempts
        // (same shape as toSnapshotStep), then pin existing attempts to it.
        await queryRunner.query(`
            INSERT INTO "task_versions" ("task_id", "version", "title", "description", "steps", "published_by", "published_at")
            SELECT t."id", 1, t."title", t."description",
                COALESCE((
                    SELECT jsonb_agg(jsonb_build_object(
                        'id', s."id", 'position', s."position", 'title', s."title", 'instruction', s."instruction",
                        'expectedResult', s."expected_result",
                        'requiredObjects', s."required_objects", 'requiredTools', s."required_tools",
                        'verificationCriteria', s."verification_criteria", 'manualChecks', s."manual_checks",
                        'commonMistakes', s."common_mistakes", 'referencePage', s."reference_page",
                        'dependsOn', s."depends_on",
                        'mediaIds', COALESCE((SELECT jsonb_agg(sm."media_id" ORDER BY sm."position") FROM "step_media" sm WHERE sm."step_id" = s."id"), '[]'::jsonb)
                    ) ORDER BY s."position")
                    FROM "task_steps" s WHERE s."task_id" = t."id"
                ), '[]'::jsonb),
                t."created_by", COALESCE(t."published_at", now())
            FROM "tasks" t
            WHERE t."status" = 'published' OR EXISTS (SELECT 1 FROM "attempts" a WHERE a."task_id" = t."id")`);
        await queryRunner.query(`UPDATE "attempts" a SET "task_version_id" = v."id" FROM "task_versions" v WHERE v."task_id" = a."task_id"`);
        await queryRunner.query(`ALTER TABLE "attempts" ALTER COLUMN "task_version_id" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "task_versions" ADD CONSTRAINT "FK_aad2d877ca2e1ec1df8dd37a265" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "task_versions" ADD CONSTRAINT "FK_91c699404cf727479bb5be7f51c" FOREIGN KEY ("published_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "attempts" ADD CONSTRAINT "FK_421d41cad21bdbeb71946f78e79" FOREIGN KEY ("task_version_id") REFERENCES "task_versions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "attempts" DROP CONSTRAINT "FK_421d41cad21bdbeb71946f78e79"`);
        await queryRunner.query(`ALTER TABLE "task_versions" DROP CONSTRAINT "FK_91c699404cf727479bb5be7f51c"`);
        await queryRunner.query(`ALTER TABLE "task_versions" DROP CONSTRAINT "FK_aad2d877ca2e1ec1df8dd37a265"`);
        await queryRunner.query(`ALTER TABLE "attempts" DROP COLUMN "task_version_id"`);
        await queryRunner.query(`DROP TABLE "task_versions"`);
        await queryRunner.query(`ALTER TABLE "attempts" ADD CONSTRAINT "FK_f9c95c354e34844122b02750813" FOREIGN KEY ("current_step_id") REFERENCES "task_steps"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "step_submissions" ADD CONSTRAINT "FK_b5552bc5dec7f8c61196715a749" FOREIGN KEY ("step_id") REFERENCES "task_steps"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

}
