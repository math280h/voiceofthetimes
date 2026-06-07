import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Guild, GuildBasedChannel, Interaction } from 'discord.js';
import {
  ChannelType,
  Client,
  Collection,
  Events,
  GatewayIntentBits,
  type GuildMember,
  MessageFlags,
  REST,
  Routes,
  type VoiceChannel,
  type VoiceState,
} from 'discord.js';
import { computeChannelAdjustment, orderChannelsForNumbering, renderChannelName } from './channels';
import {
  channelSettings,
  getCategoryConfig,
  getManagedCategoryIds,
  isManagedCategory,
} from './config';
import { ensureSchema } from './db';
import { Emoji } from './emoji';
import { normalizeForLog } from './logFormat';
import { logger } from './logger';
import {
  getChannelOwner,
  handleUserJoinChannel,
  handleUserLeaveChannel,
  removeChannelOwner,
  setChannelOwner,
} from './voiceChannelManager';

declare module 'discord.js' {
  export interface Client {
    commands: Collection<string, any>;
  }
}

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;

if (!token || !clientId) {
  logger.error('Missing DISCORD_TOKEN or DISCORD_CLIENT_ID in environment variables');
  process.exit(1);
}

try {
  await ensureSchema();
  logger.info('Database schema ready');
} catch (error) {
  logger.error({ error }, 'Failed to initialize database schema');
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
});

client.commands = new Collection();

const commandsPath = join(import.meta.dir, 'commands');
const commandFiles = readdirSync(commandsPath).filter((file: string) => file.endsWith('.ts'));

const commandsData = [];
for (const file of commandFiles) {
  const command = await import(join(commandsPath, file));
  if ('data' in command && 'execute' in command) {
    client.commands.set(command.data.name, command);
    commandsData.push(command.data.toJSON());
    logger.info(`Loaded command: ${command.data.name}`);
  } else {
    logger.warn(`Command file missing data or execute export: ${file}`);
  }
}

const rest = new REST().setToken(token);
try {
  logger.info(`Deploying ${commandsData.length} slash command(s) to Discord`);
  await rest.put(Routes.applicationCommands(clientId), { body: commandsData });
  logger.info(`Successfully deployed ${commandsData.length} slash command(s)`);
} catch (error) {
  logger.error({ error }, 'Failed to deploy commands');
  process.exit(1);
}

client.on(Events.InteractionCreate, async (interaction: Interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const command = client.commands.get(interaction.commandName);
  if (!command) {
    logger.error({ commandName: interaction.commandName }, 'Command not found');
    return;
  }

  logger.info(
    {
      command: interaction.commandName,
      user: interaction.user.username,
      userId: interaction.user.id,
      guild: interaction.guild?.name,
      guildId: interaction.guildId,
    },
    'Command executed',
  );

  try {
    await command.execute(interaction);
  } catch (error) {
    logger.error(
      {
        command: interaction.commandName,
        user: interaction.user.username,
        error,
      },
      'Command execution failed',
    );

    const errorMessage = {
      content: 'There was an error executing this command!',
      flags: MessageFlags.Ephemeral as const,
    };
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(errorMessage);
    } else {
      await interaction.reply(errorMessage);
    }
  }
});

client.on(Events.VoiceStateUpdate, async (oldState: VoiceState, newState: VoiceState) => {
  try {
    const userId = newState.id;
    const oldChannel = oldState.channel;
    const newChannel = newState.channel;

    // Only manage channels in our managed categories
    const oldChannelManaged = isManagedCategory(oldChannel?.parentId || null);
    const newChannelManaged = isManagedCategory(newChannel?.parentId || null);

    // User joined a channel
    if (!oldChannel && newChannel) {
      if (newChannelManaged) {
        logger.info(
          {
            userId,
            userName: newState.member?.user.username,
            channelId: newChannel.id,
            channelName: normalizeForLog(newChannel.name),
          },
          'User joined voice channel',
        );

        await handleUserJoinChannel(newState);
        if (newChannel.parentId) {
          await ensureEmptyChannel(newChannel.guild.id, newChannel.parentId);
        }
      }
    }
    // User left a channel
    else if (oldChannel && !newChannel) {
      if (oldChannelManaged) {
        logger.info(
          {
            userId,
            userName: oldState.member?.user.username,
            channelId: oldChannel.id,
            channelName: normalizeForLog(oldChannel.name),
          },
          'User left voice channel',
        );

        await handleUserLeaveChannel(oldState);
        if (oldChannel.parentId) {
          await ensureEmptyChannel(oldChannel.guild.id, oldChannel.parentId);
        }
      }
    }
    // User switched channels
    else if (oldChannel && newChannel && oldChannel.id !== newChannel.id) {
      if (oldChannelManaged || newChannelManaged) {
        logger.info(
          {
            userId,
            userName: newState.member?.user.username,
            oldChannelId: oldChannel.id,
            oldChannelName: normalizeForLog(oldChannel.name),
            newChannelId: newChannel.id,
            newChannelName: normalizeForLog(newChannel.name),
          },
          'User switched voice channels',
        );

        if (oldChannelManaged) {
          await handleUserLeaveChannel(oldState);
          if (oldChannel.parentId) {
            await ensureEmptyChannel(oldChannel.guild.id, oldChannel.parentId);
          }
        }
        if (newChannelManaged) {
          await handleUserJoinChannel(newState);
          if (newChannel.parentId) {
            await ensureEmptyChannel(newChannel.guild.id, newChannel.parentId);
          }
        }
      }
    }
  } catch (error) {
    logger.error({ error }, 'Error handling voice state update');
  }
});

/**
 * Ensure there is at least one empty voice channel available in a managed category
 */
async function ensureEmptyChannel(guildId: string, categoryId: string): Promise<void> {
  try {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return;

    if (!isManagedCategory(categoryId)) {
      return;
    }

    const categoryConfig = getCategoryConfig(categoryId);
    if (!categoryConfig) return;

    const { minTotalChannels, bufferChannels, nameTemplate } = channelSettings;

    const voiceChannels = guild.channels.cache.filter(
      (channel: GuildBasedChannel) =>
        channel.type === ChannelType.GuildVoice && channel.parentId === categoryId,
    );

    const emptyChannels = voiceChannels.filter(
      (channel: any) => channel.members.filter((m: GuildMember) => !m.user.bot).size === 0,
    );

    const totalChannelCount = voiceChannels.size;
    const emptyChannelCount = emptyChannels.size;

    const { create: channelsToCreate, delete: channelsToDelete } = computeChannelAdjustment({
      totalChannels: totalChannelCount,
      emptyChannels: emptyChannelCount,
      minTotalChannels,
      bufferChannels,
    });
    const occupiedChannelCount = totalChannelCount - emptyChannelCount;

    if (channelsToCreate > 0) {
      // Find the highest position to ensure new channels are created at the bottom
      const highestPosition =
        voiceChannels.size > 0
          ? Math.max(...Array.from(voiceChannels.values()).map((ch: any) => ch.position))
          : 0;

      for (let i = 0; i < channelsToCreate; i++) {
        const channelNumber = totalChannelCount + i + 1;
        const channelName = renderChannelName(nameTemplate, categoryConfig.name, channelNumber);

        const newChannel = await guild.channels.create({
          name: channelName,
          type: ChannelType.GuildVoice,
          parent: categoryId,
          userLimit: 0, // No limit by default
          position: highestPosition + i + 1, // Create at bottom to prevent empty channels appearing above occupied ones
        });

        logger.info(
          {
            guildId,
            categoryId: categoryId,
            channelId: newChannel.id,
            channelName: normalizeForLog(newChannel.name),
            totalChannels: totalChannelCount + i + 1,
            emptyChannels: emptyChannelCount + i + 1,
            minTotal: minTotalChannels,
            bufferChannels: bufferChannels,
          },
          'Created new voice channel',
        );
      }

      await reorderChannels(guild, categoryId);
    } else if (channelsToDelete > 0) {
      // Get empty channels sorted by position (delete highest numbered channels)
      const emptyChannelArray = Array.from(emptyChannels.values()).sort(
        (a: any, b: any) => b.position - a.position,
      );

      for (let i = 0; i < channelsToDelete; i++) {
        const channelToDelete = emptyChannelArray[i];
        if (channelToDelete) {
          try {
            await channelToDelete.delete();
            logger.info(
              {
                guildId,
                categoryId: categoryId,
                channelId: channelToDelete.id,
                channelName: normalizeForLog(channelToDelete.name),
                totalChannels: totalChannelCount - (i + 1),
                emptyChannels: emptyChannelCount - (i + 1),
                minTotal: minTotalChannels,
                bufferChannels: bufferChannels,
              },
              'Deleted excess empty channel',
            );
          } catch (error) {
            logger.error(
              { error, channelId: channelToDelete.id },
              'Failed to delete excess channel',
            );
          }
        }
      }

      await reorderChannels(guild, categoryId);
    } else if (occupiedChannelCount > 0 && emptyChannelCount > 0) {
      // If we have both occupied and empty channels, re-sync to ensure occupied channels are always on top
      await reorderChannels(guild, categoryId);
    }
  } catch (error) {
    logger.error({ error, guildId, categoryId: categoryId }, 'Failed to ensure empty channel');
  }
}

/**
 * Compute the set of channel IDs in a guild that currently hold at least one
 * non-bot member, based on the guild's voice states.
 */
function getOccupiedChannelIds(guild: Guild): Set<string> {
  const occupied = new Set<string>();
  for (const voiceState of guild.voiceStates.cache.values()) {
    if (voiceState.channelId && !voiceState.member?.user.bot) {
      occupied.add(voiceState.channelId);
    }
  }
  return occupied;
}

/**
 * Reorder and rename channels in a single guild's category without touching
 * ownership or limits. Used during runtime when users join/leave to keep
 * occupied channels on top.
 */
async function reorderChannels(guild: Guild, categoryId: string): Promise<void> {
  const categoryConfig = getCategoryConfig(categoryId);
  if (!categoryConfig) return;

  try {
    const voiceChannels = guild.channels.cache.filter(
      (channel: GuildBasedChannel) =>
        channel.type === ChannelType.GuildVoice && channel.parentId === categoryId,
    ) as Collection<string, VoiceChannel>;

    const occupiedIds = getOccupiedChannelIds(guild);
    const channels = orderChannelsForNumbering(
      Array.from(voiceChannels.values()),
      (channel) => occupiedIds.has(channel.id),
      (channel) => channel.position,
    );

    // Update channel names and positions only - don't touch ownership or limits
    for (let i = 0; i < channels.length; i++) {
      const channel = channels[i];
      if (!channel) continue;

      const channelNumber = i + 1;
      const expectedName = renderChannelName(
        channelSettings.nameTemplate,
        categoryConfig.name,
        channelNumber,
      );
      const expectedPosition = i;

      const needsRename = channel.name !== expectedName;
      const needsReposition = channel.position !== expectedPosition;

      if (needsRename || needsReposition) {
        try {
          const updateData: any = {};
          if (needsRename) updateData.name = expectedName;
          if (needsReposition) updateData.position = expectedPosition;

          await channel.edit(updateData);

          logger.info(
            {
              channelId: channel.id,
              oldName: needsRename ? normalizeForLog(channel.name) : undefined,
              newName: normalizeForLog(expectedName),
              oldPosition: needsReposition ? channel.position : undefined,
              newPosition: expectedPosition,
            },
            'Reordered channel (preserving ownership/limits)',
          );
        } catch (error) {
          logger.error({ error, channelId: channel.id }, 'Failed to reorder channel');
        }
      }
    }
  } catch (error) {
    logger.error({ error, guildId: guild.id, categoryId }, 'Failed to reorder channels');
  }
}

/**
 * Sync existing voice channels on startup
 */
async function syncExistingChannels(): Promise<void> {
  logger.info('Starting channel sync...');

  let totalChannelsChecked = 0;
  let leadershipAssigned = 0;
  let channelsRenamed = 0;
  let channelsReset = 0;

  for (const guild of client.guilds.cache.values()) {
    for (const categoryId of getManagedCategoryIds()) {
      const categoryConfig = getCategoryConfig(categoryId);
      if (!categoryConfig) continue;

      try {
        const voiceChannels = guild.channels.cache.filter(
          (channel: GuildBasedChannel) =>
            channel.type === ChannelType.GuildVoice && channel.parentId === categoryId,
        ) as Collection<string, VoiceChannel>;

        totalChannelsChecked += voiceChannels.size;

        // Sort channels so occupied ones get the lowest numbers (1, 2, 3...) and
        // empty channels get the higher numbers.
        const occupiedIds = getOccupiedChannelIds(guild);
        const channels = orderChannelsForNumbering(
          Array.from(voiceChannels.values()),
          (channel) => occupiedIds.has(channel.id),
          (channel) => channel.position,
        );

        for (let i = 0; i < channels.length; i++) {
          const channel = channels[i];
          if (!channel) continue;

          const channelNumber = i + 1;
          const expectedName = renderChannelName(
            channelSettings.nameTemplate,
            categoryConfig.name,
            channelNumber,
          );
          const expectedPosition = i;

          const needsRename = channel.name !== expectedName;
          const needsReposition = channel.position !== expectedPosition;

          if (needsRename || needsReposition) {
            try {
              const updateData: any = {};
              if (needsRename) updateData.name = expectedName;
              if (needsReposition) updateData.position = expectedPosition;

              await channel.edit(updateData);

              if (needsRename) {
                channelsRenamed++;
                logger.info(
                  {
                    channelId: channel.id,
                    oldName: normalizeForLog(channel.name),
                    newName: normalizeForLog(expectedName),
                    position: expectedPosition,
                  },
                  'Renamed and repositioned channel',
                );
              } else {
                logger.info(
                  {
                    channelId: channel.id,
                    channelName: normalizeForLog(channel.name),
                    oldPosition: channel.position,
                    newPosition: expectedPosition,
                  },
                  'Repositioned channel',
                );
              }
            } catch (error) {
              logger.error({ error, channelId: channel.id }, 'Failed to update channel');
            }
          }

          // Check voice states directly from guild cache instead of channel.members
          // This is more reliable on startup when voice states may not be fully populated in channel.members
          const membersInChannel = guild.voiceStates.cache.filter(
            (voiceState) => voiceState.channelId === channel.id && !voiceState.member?.user.bot,
          );

          if (membersInChannel.size > 0) {
            // Channel has people, check if it has leadership
            const currentLeader = await getChannelOwner(channel.id);

            if (!currentLeader) {
              // Assign leadership to the first person
              const firstVoiceState = membersInChannel.first();
              if (firstVoiceState?.member) {
                await setChannelOwner(channel.id, guild.id, firstVoiceState.member.id);
                leadershipAssigned++;
                logger.info(
                  {
                    channelId: channel.id,
                    channelName: normalizeForLog(channel.name),
                    leaderId: firstVoiceState.member.id,
                    leaderName: firstVoiceState.member.user.username,
                  },
                  'Assigned leadership during sync',
                );
              }
            }
          } else {
            // Channel is actually empty - reset it completely
            const currentLeader = await getChannelOwner(channel.id);
            if (currentLeader || channel.userLimit !== 0) {
              try {
                // Remove leadership from database
                if (currentLeader) {
                  await removeChannelOwner(channel.id);
                }

                // Reset user limit to 0
                if (channel.userLimit !== 0) {
                  await channel.edit({ userLimit: 0 });
                }

                channelsReset++;
                logger.info(
                  {
                    channelId: channel.id,
                    channelName: normalizeForLog(channel.name),
                    hadLeader: !!currentLeader,
                    hadLimit: channel.userLimit !== 0,
                  },
                  'Reset empty channel during sync',
                );
              } catch (error) {
                logger.error({ error, channelId: channel.id }, 'Failed to reset empty channel');
              }
            }
          }
        }

        // Ensure minimum channels for the managed category
        await ensureEmptyChannel(guild.id, categoryId);
      } catch (error) {
        logger.error(
          { error, guildId: guild.id, guildName: guild.name, categoryId },
          'Failed to sync guild channels',
        );
      }
    }
  }

  logger.info(
    {
      totalChannelsChecked,
      channelsRenamed,
      channelsReset,
      leadershipAssigned,
      guildsProcessed: client.guilds.cache.size,
    },
    'Channel sync completed',
  );
}

client.on(Events.ClientReady, async () => {
  logger.info(
    {
      username: client.user?.username,
      guildCount: client.guilds.cache.size,
    },
    `${Emoji.MusicalNote} Voice of The Times is ready!`,
  );

  try {
    await syncExistingChannels();
  } catch (error) {
    logger.error({ error }, 'Failed to sync channels on startup');
  }
});

client.on(Events.ChannelDelete, async (channel) => {
  // Only care about voice channels in our managed categories
  if (channel.type !== ChannelType.GuildVoice) return;
  if (!isManagedCategory(channel.parentId)) return;

  const categoryId = channel.parentId;
  const guildId = channel.guildId;

  try {
    await removeChannelOwner(channel.id);
    logger.info(
      {
        channelId: channel.id,
        channelName: normalizeForLog(channel.name),
        guildId: guildId,
        categoryId: categoryId,
      },
      'Cleaned up database entry for deleted voice channel',
    );

    // Ensure we still meet minimum channel requirements after deletion
    if (categoryId) {
      await ensureEmptyChannel(guildId, categoryId);
      logger.debug(
        {
          guildId: guildId,
          categoryId: categoryId,
        },
        'Rebalanced channels after manual deletion',
      );
    }
  } catch (error) {
    logger.error({ error, channelId: channel.id }, 'Failed to cleanup deleted channel');
  }
});

client.on(Events.Error, (error: Error) => {
  logger.error({ error }, 'Discord client error');
});

process.on('unhandledRejection', (error: unknown) => {
  logger.error({ error }, 'Unhandled promise rejection');
});

await client.login(token);
