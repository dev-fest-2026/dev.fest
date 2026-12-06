import type { PublicUser } from '@guidelens/shared';

// Types @CurrentUser(), request.user and the session store's `extra`.
declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: PublicUser;
    sessionExtra: { user: PublicUser };
  }
}
