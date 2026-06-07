import {
  ChannelType,
  type ChatInputCommandInteraction,
  type GuildMember,
  MessageFlags,
  SlashCommandBuilder,
  type SlashCommandIntegerOption,
  type SlashCommandSubcommandBuilder,
} from 'discord.js';
import { Emoji } from '../emoji';
import { logger } from '../logger';
import { getChannelOwner, hasOverridePermission, setChannelLimit } from '../voiceChannelManager';

export const data = new SlashCommandBuilder()
  .setName('voicelimit')
  .setDescription('Manage voice channel user limit')
  .addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
    subcommand
      .setName('set')
      .setDescription('Set the user limit for your voice channel')
      .addIntegerOption((option: SlashCommandIntegerOption) =>
        option
          .setName('limit')
          .setDescription('The maximum number of users (0 for unlimited)')
          .setRequired(true)
          .setMinValue(0)
          .setMaxValue(99),
      ),
  )
  .addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
    subcommand.setName('remove').setDescription('Remove the user limit from your voice channel'),
  )
  .addSubcommand((subcommand: SlashCommandSubcommandBuilder) =>
    subcommand.setName('info').setDescription('Get information about your current voice channel'),
  );

export async function execute(interaction: ChatInputCommandInteraction) {
  const subcommand = interaction.options.getSubcommand();
  const member = interaction.member;

  if (!member || typeof member.user === 'undefined') {
    await interaction.reply({
      content: `${Emoji.Error} Unable to verify your membership.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const voiceState = interaction.guild?.voiceStates.cache.get(member.user.id);
  if (!voiceState?.channel) {
    await interaction.reply({
      content: `${Emoji.Error} You must be in a voice channel to use this command!`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const channel = voiceState.channel;
  if (channel.type !== ChannelType.GuildVoice) {
    await interaction.reply({
      content: `${Emoji.Error} This command only works in voice channels!`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const currentLeader = await getChannelOwner(channel.id);
  const isLeader = currentLeader === member.user.id;
  const hasOverride = hasOverridePermission(voiceState);

  // Check permissions (must be leader or have override permission)
  if (!isLeader && !hasOverride && (subcommand === 'set' || subcommand === 'remove')) {
    await interaction.reply({
      content: `${Emoji.Error} You must be the first person who joined this channel (or have override permissions) to change the limit!`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  switch (subcommand) {
    case 'set': {
      const limit = interaction.options.getInteger('limit', true);

      // Check if limit is lower than current member count
      if (limit > 0) {
        const currentMemberCount = channel.members.filter((m: GuildMember) => !m.user.bot).size;
        if (limit < currentMemberCount) {
          await interaction.reply({
            content: `${Emoji.Error} Cannot set limit to **${limit}** - there are currently **${currentMemberCount}** people in the channel! Please set a higher limit or wait for people to leave.`,
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
      }

      try {
        await setChannelLimit(channel.id, limit === 0 ? null : limit);

        // Update the actual Discord channel
        await channel.setUserLimit(limit);

        logger.info(
          {
            userId: member.user.id,
            userName: member.user.username,
            channelId: channel.id,
            channelName: channel.name,
            limit,
          },
          'User set channel limit',
        );

        await interaction.reply({
          content:
            limit === 0
              ? `${Emoji.Success} Removed user limit from **${channel.name}**!`
              : `${Emoji.Success} Set user limit to **${limit}** for **${channel.name}**!`,
          flags: MessageFlags.Ephemeral,
        });
      } catch (error) {
        logger.error({ error, channelId: channel.id }, 'Failed to set channel limit');
        await interaction.reply({
          content: `${Emoji.Error} Failed to set the channel limit. Please try again.`,
          flags: MessageFlags.Ephemeral,
        });
      }
      break;
    }

    case 'remove': {
      try {
        await setChannelLimit(channel.id, null);

        // Update the actual Discord channel
        await channel.setUserLimit(0);

        logger.info(
          {
            userId: member.user.id,
            userName: member.user.username,
            channelId: channel.id,
            channelName: channel.name,
          },
          'User removed channel limit',
        );

        await interaction.reply({
          content: `${Emoji.Success} Removed user limit from **${channel.name}**!`,
          flags: MessageFlags.Ephemeral,
        });
      } catch (error) {
        logger.error({ error, channelId: channel.id }, 'Failed to remove channel limit');
        await interaction.reply({
          content: `${Emoji.Error} Failed to remove the channel limit. Please try again.`,
          flags: MessageFlags.Ephemeral,
        });
      }
      break;
    }

    case 'info': {
      const currentLimit = channel.userLimit;
      const memberCount = channel.members.filter((m: GuildMember) => !m.user.bot).size;
      const leaderMention = currentLeader ? `<@${currentLeader}>` : 'None';

      await interaction.reply({
        content: [
          `**Voice Channel Information**`,
          `${Emoji.Channel} Channel: **${channel.name}**`,
          `${Emoji.Leader} Current Leader: ${leaderMention}`,
          `${Emoji.Members} Members: **${memberCount}**${currentLimit > 0 ? `/${currentLimit}` : ''}`,
          `${Emoji.Limit} User Limit: ${currentLimit === 0 ? '**Unlimited**' : `**${currentLimit}**`}`,
          isLeader ? `\n${Emoji.Sparkles} You are the leader of this channel!` : '',
          hasOverride && !isLeader ? `\n${Emoji.Star} You have override permissions!` : '',
        ].join('\n'),
        flags: MessageFlags.Ephemeral,
      });
      break;
    }
  }
}
