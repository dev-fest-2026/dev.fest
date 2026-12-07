import '../auth/auth.types.js';
import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  verifyStepSchema,
  type PublicUser,
  type VerificationResult,
  type VerifyStepInput,
} from '@guidelens/shared';
import { CurrentUser } from '@nestjs/authentication';
import { Roles } from '../auth/roles.decorator.js';
import { VerificationService } from './verification.service.js';

@Controller('attempts')
export class VerificationController {
  constructor(private readonly verification: VerificationService) {}

  /** Checks the latest photo of the current step; approves and advances only on APPROVED. */
  @Roles('intern')
  @Post(':id/verify')
  @HttpCode(200)
  verify(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: verifyStepSchema }) body: VerifyStepInput,
    @CurrentUser() user: PublicUser,
  ): Promise<VerificationResult> {
    return this.verification.verify(id, body, user);
  }
}
