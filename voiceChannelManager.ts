import { ChannelType, type GuildMember, PermissionFlagsBits, type VoiceState } from 'discord.js';
import { isManagedCategory } from './config';
import { sql } from './db';
import { normalizeForLog } from './logFormat';
import { logger } from './logger';

interface ChannelOwnership {
  channel_id: string;
  guild_id: string;
  owner_id: string;
  user_limit: number | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Get the leader of a voice channel
 */
export async function getChannelOwner(channelId: string): Promise<string | null> {
  const result = await sql<ChannelOwnership[]>`
    SELECT owner_id FROM voice_channel_ownership
    WHERE channel_id = ${channelId}
  `;
  return result[0]?.owner_id || null;
}

/**
 * Set or update the leader of a voice channel
 */
export async function setChannelOwner(
  channelId: string,
  guildId: string,
  ownerId: string,
): Promise<void> {
  await sql`
    INSERT INTO voice_channel_ownership (channel_id, guild_id, owner_id, updated_at)
    VALUES (${channelId}, ${guildId}, ${ownerId}, NOW())
    ON CONFLICT (channel_id)
    DO UPDATE SET owner_id = ${ownerId}, updated_at = NOW()
  `;
}

/**
 * Remove channel leadership when channel is empty
 */
export async function removeChannelOwner(channelId: string): Promise<void> {
  await sql`
    DELETE FROM voice_channel_ownership
    WHERE channel_id = ${channelId}
  `;
}

/**
 * Set user limit for a voice channel
 */
export async function setChannelLimit(channelId: string, limit: number | null): Promise<void> {
  await sql`
    UPDATE voice_channel_ownership
    SET user_limit = ${limit}, updated_at = NOW()
    WHERE channel_id = ${channelId}
  `;

  logger.info({ channelId, limit }, 'Updated channel limit');
}

/**
 * Check if user has override permissions (specific role or admin)
 */
export function hasOverridePermission(voiceState: VoiceState): boolean {
  const member = voiceState.member;
  if (!member) return false;

  if (member.permissions.has(PermissionFlagsBits.Administrator)) {
    return true;
  }

  const overrideRoleId = process.env.OVERRIDE_ROLE_ID;
  if (overrideRoleId && member.roles.cache.has(overrideRoleId)) {
    return true;
  }

  return false;
}

/**
 * Handle when a user joins a voice channel
 */
export async function handleUserJoinChannel(newState: VoiceState): Promise<void> {
  const channel = newState.channel;
  if (!channel || channel.type !== ChannelType.GuildVoice) return;

  // Only manage channels in our managed categories
  if (!isManagedCategory(channel.parentId)) return;

  const members = channel.members.filter((m: GuildMember) => !m.user.bot);

  // If this is the first person to join, make them the leader
  if (members.size === 1 && newState.member) {
    await setChannelOwner(channel.id, channel.guild.id, newState.member.id);
    logger.info(
      {
        channelId: channel.id,
        channelName: normalizeForLog(channel.name),
        leaderId: newState.member.id,
        leaderName: newState.member.user.username,
      },
      'Set channel leader (first to join)',
    );
  }
}

/**
 * Handle when a user leaves a voice channel
 */
export async function handleUserLeaveChannel(oldState: VoiceState): Promise<void> {
  const channel = oldState.channel;
  if (!channel || channel.type !== ChannelType.GuildVoice) return;

  // Only manage channels in our managed categories
  if (!isManagedCategory(channel.parentId)) return;

  const members = channel.members.filter((m: GuildMember) => !m.user.bot);

  // If channel is now empty, remove leadership
  if (members.size === 0) {
    await removeChannelOwner(channel.id);

    // Reset the channel user limit to unlimited
    try {
      await channel.edit({ userLimit: 0 });
      logger.info(
        {
          channelId: channel.id,
          channelName: normalizeForLog(channel.name),
        },
        'Removed channel leadership and reset user limit (channel empty)',
      );
    } catch (error) {
      logger.error({ error, channelId: channel.id }, 'Failed to reset channel user limit');
    }
  } else {
    // If the leader left, assign leadership to the next person
    const currentOwner = await getChannelOwner(channel.id);
    if (currentOwner === oldState.member?.id) {
      const nextOwner = members.first();
      if (nextOwner) {
        await setChannelOwner(channel.id, channel.guild.id, nextOwner.id);
        logger.info(
          {
            channelId: channel.id,
            channelName: normalizeForLog(channel.name),
            oldLeaderId: currentOwner,
            newLeaderId: nextOwner.id,
            newLeaderName: nextOwner.user.username,
          },
          'Transferred channel leadership',
        );
      }
    }
  }
}
