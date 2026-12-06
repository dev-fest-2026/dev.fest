import { MigrationInterface, QueryRunner } from "typeorm";

export class Phase1Schema1796528447707 implements MigrationInterface {
    name = 'Phase1Schema1796528447707'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TYPE "public"."media_kind" AS ENUM('image', 'video')`);
        await queryRunner.query(`CREATE TYPE "public"."media_status" AS ENUM('pending', 'ready', 'rejected')`);
        await queryRunner.query(`CREATE TABLE "media_assets" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "uploaded_by" uuid NOT NULL, "kind" "public"."media_kind" NOT NULL, "status" "public"."media_status" NOT NULL DEFAULT 'pending', "content_type" character varying(100) NOT NULL, "size_bytes" bigint NOT NULL, "storage_key" character varying(512) NOT NULL, "original_filename" character varying(255), "width" integer, "height" integer, "duration_seconds" numeric(8,2), "checksum_sha256" character(64), "check_results" jsonb NOT NULL DEFAULT '[]', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_8519ae0d2926772a395d110a1af" UNIQUE ("storage_key"), CONSTRAINT "PK_ca47e9f67a5e5d8af1e75d66ee6" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_b8909597cf71b1748f5cc37b67" ON "media_assets"  ("uploaded_by") `);
        await queryRunner.query(`CREATE TABLE "step_media" ("step_id" uuid NOT NULL, "media_id" uuid NOT NULL, "position" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_e9dc4c0690deed30f1a53c2ada4" PRIMARY KEY ("step_id", "media_id"))`);
        await queryRunner.query(`CREATE TABLE "task_steps" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "task_id" uuid NOT NULL, "position" integer NOT NULL, "title" character varying(200) NOT NULL, "instruction" text NOT NULL, "expected_result" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_6819d839f341f840be6b40d2c82" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_3c8becef845c9582ba6242dfe6" ON "task_steps"  ("task_id", "position") `);
        await queryRunner.query(`CREATE TYPE "public"."task_status" AS ENUM('draft', 'published', 'archived')`);
        await queryRunner.query(`CREATE TABLE "tasks" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "title" character varying(200) NOT NULL, "description" text NOT NULL DEFAULT '', "status" "public"."task_status" NOT NULL DEFAULT 'draft', "created_by" uuid NOT NULL, "published_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_8d12ff38fcc62aaba2cab748772" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_6086c8dafbae729a930c04d865" ON "tasks"  ("status") `);
        await queryRunner.query(`CREATE TYPE "public"."submission_status" AS ENUM('pending', 'approved', 'rejected')`);
        await queryRunner.query(`CREATE TABLE "step_submissions" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "attempt_id" uuid NOT NULL, "step_id" uuid NOT NULL, "media_id" uuid NOT NULL, "status" "public"."submission_status" NOT NULL DEFAULT 'pending', "reviewer_id" uuid, "reviewer_note" text, "reviewed_at" TIMESTAMP WITH TIME ZONE, "ai_result" jsonb, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_62a890029e59d6590855a5f1082" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_baf1fa4aa61292f39a36ee2683" ON "step_submissions"  ("attempt_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_261f66a78bf5afec487260fcbe" ON "step_submissions"  ("status") `);
        await queryRunner.query(`CREATE TYPE "public"."attempt_status" AS ENUM('in_progress', 'completed', 'abandoned')`);
        await queryRunner.query(`CREATE TABLE "attempts" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "task_id" uuid NOT NULL, "intern_id" uuid NOT NULL, "status" "public"."attempt_status" NOT NULL DEFAULT 'in_progress', "current_step_id" uuid, "started_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "completed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_295ca261e361fd2fd217754dcac" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_13a07d9d424886befd7a125341" ON "attempts"  ("intern_id", "status") `);
        await queryRunner.query(`CREATE TABLE "user_sessions" ("id" character varying(128) NOT NULL, "user_id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "last_active_at" TIMESTAMP WITH TIME ZONE NOT NULL, "mfa" jsonb, "metadata" jsonb, CONSTRAINT "PK_e93e031a5fed190d4789b6bfd83" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_e9658e959c490b0a634dfc5478" ON "user_sessions"  ("user_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_dbc81ff542b1b3366bae195f2a" ON "user_sessions"  ("expires_at") `);
        await queryRunner.query(`ALTER TABLE "users" ADD "password_hash" text`);
        await queryRunner.query(`ALTER TABLE "media_assets" ADD CONSTRAINT "FK_b8909597cf71b1748f5cc37b675" FOREIGN KEY ("uploaded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "step_media" ADD CONSTRAINT "FK_d17b004d4abaa3599d49f4ae455" FOREIGN KEY ("step_id") REFERENCES "task_steps"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "step_media" ADD CONSTRAINT "FK_7542eeaa5f75a040d1d9b566694" FOREIGN KEY ("media_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "task_steps" ADD CONSTRAINT "FK_b8e470caf2d7cafb9340c630587" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "tasks" ADD CONSTRAINT "FK_9fc727aef9e222ebd09dc8dac08" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "step_submissions" ADD CONSTRAINT "FK_baf1fa4aa61292f39a36ee26835" FOREIGN KEY ("attempt_id") REFERENCES "attempts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "step_submissions" ADD CONSTRAINT "FK_b5552bc5dec7f8c61196715a749" FOREIGN KEY ("step_id") REFERENCES "task_steps"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "step_submissions" ADD CONSTRAINT "FK_2d8a4a505c93fdd02e47c6d370a" FOREIGN KEY ("media_id") REFERENCES "media_assets"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "step_submissions" ADD CONSTRAINT "FK_9410902c462301b17f8f6f2f4f7" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "attempts" ADD CONSTRAINT "FK_f778ac200071b6bd4b4c7bb7cb0" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "attempts" ADD CONSTRAINT "FK_182b0cd8064fb89454dae554954" FOREIGN KEY ("intern_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "attempts" ADD CONSTRAINT "FK_f9c95c354e34844122b02750813" FOREIGN KEY ("current_step_id") REFERENCES "task_steps"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "user_sessions" ADD CONSTRAINT "FK_e9658e959c490b0a634dfc54783" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user_sessions" DROP CONSTRAINT "FK_e9658e959c490b0a634dfc54783"`);
        await queryRunner.query(`ALTER TABLE "attempts" DROP CONSTRAINT "FK_f9c95c354e34844122b02750813"`);
        await queryRunner.query(`ALTER TABLE "attempts" DROP CONSTRAINT "FK_182b0cd8064fb89454dae554954"`);
        await queryRunner.query(`ALTER TABLE "attempts" DROP CONSTRAINT "FK_f778ac200071b6bd4b4c7bb7cb0"`);
        await queryRunner.query(`ALTER TABLE "step_submissions" DROP CONSTRAINT "FK_9410902c462301b17f8f6f2f4f7"`);
        await queryRunner.query(`ALTER TABLE "step_submissions" DROP CONSTRAINT "FK_2d8a4a505c93fdd02e47c6d370a"`);
        await queryRunner.query(`ALTER TABLE "step_submissions" DROP CONSTRAINT "FK_b5552bc5dec7f8c61196715a749"`);
        await queryRunner.query(`ALTER TABLE "step_submissions" DROP CONSTRAINT "FK_baf1fa4aa61292f39a36ee26835"`);
        await queryRunner.query(`ALTER TABLE "tasks" DROP CONSTRAINT "FK_9fc727aef9e222ebd09dc8dac08"`);
        await queryRunner.query(`ALTER TABLE "task_steps" DROP CONSTRAINT "FK_b8e470caf2d7cafb9340c630587"`);
        await queryRunner.query(`ALTER TABLE "step_media" DROP CONSTRAINT "FK_7542eeaa5f75a040d1d9b566694"`);
        await queryRunner.query(`ALTER TABLE "step_media" DROP CONSTRAINT "FK_d17b004d4abaa3599d49f4ae455"`);
        await queryRunner.query(`ALTER TABLE "media_assets" DROP CONSTRAINT "FK_b8909597cf71b1748f5cc37b675"`);
        await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "password_hash"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_dbc81ff542b1b3366bae195f2a"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_e9658e959c490b0a634dfc5478"`);
        await queryRunner.query(`DROP TABLE "user_sessions"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_13a07d9d424886befd7a125341"`);
        await queryRunner.query(`DROP TABLE "attempts"`);
        await queryRunner.query(`DROP TYPE "public"."attempt_status"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_261f66a78bf5afec487260fcbe"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_baf1fa4aa61292f39a36ee2683"`);
        await queryRunner.query(`DROP TABLE "step_submissions"`);
        await queryRunner.query(`DROP TYPE "public"."submission_status"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_6086c8dafbae729a930c04d865"`);
        await queryRunner.query(`DROP TABLE "tasks"`);
        await queryRunner.query(`DROP TYPE "public"."task_status"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_3c8becef845c9582ba6242dfe6"`);
        await queryRunner.query(`DROP TABLE "task_steps"`);
        await queryRunner.query(`DROP TABLE "step_media"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_b8909597cf71b1748f5cc37b67"`);
        await queryRunner.query(`DROP TABLE "media_assets"`);
        await queryRunner.query(`DROP TYPE "public"."media_status"`);
        await queryRunner.query(`DROP TYPE "public"."media_kind"`);
    }

}
