import {
  ChannelType,
  type ChatInputCommandInteraction,
  type GuildMember,
  MessageFlags,
  SlashCommandBuilder,
} from 'discord.js';
import { Emoji } from '../emoji';
import { logger } from '../logger';
import { getChannelOwner, hasOverridePermission, setChannelOwner } from '../voiceChannelManager';

export const data = new SlashCommandBuilder()
  .setName('lead')
  .setDescription('Transfer channel leadership or view current leader')
  .addSubcommand((subcommand) =>
    subcommand
      .setName('transfer')
      .setDescription('Transfer leadership to another member in this channel')
      .addUserOption((option) =>
        option
          .setName('user')
          .setDescription('The user to transfer leadership to')
          .setRequired(true),
      ),
  )
  .addSubcommand((subcommand) =>
    subcommand.setName('info').setDescription('View the current leader of this channel'),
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

  switch (subcommand) {
    case 'transfer': {
      // Check permissions (must be leader or have override permission)
      if (!isLeader && !hasOverride) {
        await interaction.reply({
          content: `${Emoji.Error} You must be the channel leader (or have override permissions) to transfer leadership!`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      const targetUser = interaction.options.getUser('user', true);

      // Check if target user is in the same voice channel
      const targetVoiceState = interaction.guild?.voiceStates.cache.get(targetUser.id);
      if (!targetVoiceState || targetVoiceState.channelId !== channel.id) {
        await interaction.reply({
          content: `${Emoji.Error} ${targetUser.username} is not in this voice channel!`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      // Can't transfer to yourself
      if (targetUser.id === member.user.id) {
        await interaction.reply({
          content: `${Emoji.Error} You are already the leader!`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      // Can't transfer to bots
      if (targetUser.bot) {
        await interaction.reply({
          content: `${Emoji.Error} You cannot transfer leadership to a bot!`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      try {
        await setChannelOwner(channel.id, channel.guild.id, targetUser.id);

        logger.info(
          {
            channelId: channel.id,
            channelName: channel.name,
            oldLeaderId: member.user.id,
            oldLeaderName: member.user.username,
            newLeaderId: targetUser.id,
            newLeaderName: targetUser.username,
          },
          'Leadership transferred',
        );

        await interaction.reply({
          content: `${Emoji.Success} Transferred leadership of **${channel.name}** to ${targetUser}!`,
        });
      } catch (error) {
        logger.error({ error, channelId: channel.id }, 'Failed to transfer leadership');
        await interaction.reply({
          content: `${Emoji.Error} Failed to transfer leadership. Please try again.`,
          flags: MessageFlags.Ephemeral,
        });
      }
      break;
    }

    case 'info': {
      const leaderMention = currentLeader ? `<@${currentLeader}>` : 'None';
      const memberCount = channel.members.filter((m: GuildMember) => !m.user.bot).size;

      await interaction.reply({
        content: [
          `**Voice Channel Leadership**`,
          `${Emoji.Channel} Channel: **${channel.name}**`,
          `${Emoji.Leader} Current Leader: ${leaderMention}`,
          `${Emoji.Members} Members: **${memberCount}**`,
          isLeader ? `\n${Emoji.Sparkles} You are the leader of this channel!` : '',
          hasOverride && !isLeader ? `\n${Emoji.Star} You have override permissions!` : '',
        ].join('\n'),
        flags: MessageFlags.Ephemeral,
      });
      break;
    }
  }
}
