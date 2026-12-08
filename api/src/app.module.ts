import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthGuard } from './auth.guard';
import { BingoController } from './bingo.controller';
import { BlocksController } from './blocks.controller';
import { BarsController } from './bars/bars.controller';
import { DbModule } from './db';
import { DrinksController } from './drinks.controller';
import { EntriesController } from './entries.controller';
import { FeedController } from './feed.controller';
import { FriendshipsController } from './friendships.controller';
import { LeaderboardController } from './leaderboard.controller';
import { NightOutsController } from './night-outs.controller';
import { ProfilesController } from './profiles.controller';
import { ReactionsController } from './reactions.controller';
import { RecapController } from './recap.controller';
import { StorageService } from './storage.service';
import { CollectionController } from './collection.controller';
import { CommentsController } from './comments.controller';

@Module({
  imports: [
    DbModule,
    // Per-IP backstop, generous enough for normal tapping around; the
    // abuse-prone writes carry tighter @Throttle overrides.
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 300 }] }),
  ],
  controllers: [
    CollectionController,
    ProfilesController,
    EntriesController,
    FeedController,
    FriendshipsController,
    NightOutsController,
    DrinksController,
    BarsController,
    ReactionsController,
    BlocksController,
    LeaderboardController,
    RecapController,
    CommentsController,
    BingoController,
  ],
  providers: [
    StorageService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
