import type { Config } from '../../config.js';
import { InternalError } from '../../shared/errors.js';
import type { Logger } from '../../shared/logger.js';
import type { Channel, ChannelAdapter } from './adapter.js';
import { FakeChannelAdapter } from './fake/adapter.js';
import { TelegramAdapter } from './telegram/adapter.js';
import { WhatsAppAdapter } from './whatsapp/adapter.js';
import type { Clock } from '../../shared/time.js';

/**
 * Un adapter por canal. El outbox pide el del canal del link, no el "activo":
 * un link viejo de Telegram se sigue atendiendo aunque `CHANNEL=whatsapp`.
 */
export interface ChannelRegistry {
  readonly active: Channel;
  get(channel: Channel): ChannelAdapter;
  /** Solo si el adapter existe en este proceso (tiene credenciales). */
  has(channel: Channel): boolean;
}

export function createChannelRegistry(
  config: Config,
  logger: Logger,
  clock: Clock,
): ChannelRegistry {
  const adapters = new Map<Channel, ChannelAdapter>();
  adapters.set('fake', new FakeChannelAdapter());

  if (config.channel.telegram.botToken !== undefined) {
    adapters.set(
      'telegram',
      new TelegramAdapter({ botToken: config.channel.telegram.botToken, logger }),
    );
  }
  const wa = config.channel.whatsapp;
  if (
    wa.phoneNumberId !== undefined &&
    wa.accessToken !== undefined &&
    wa.graphVersion !== undefined
  ) {
    adapters.set(
      'whatsapp',
      new WhatsAppAdapter({
        phoneNumberId: wa.phoneNumberId,
        accessToken: wa.accessToken,
        graphVersion: wa.graphVersion,
        logger,
        clock,
      }),
    );
  }

  return {
    active: config.channel.active,
    get(channel) {
      const adapter = adapters.get(channel);
      if (adapter === undefined) {
        throw new InternalError(`No hay adapter para el canal ${channel} en este proceso`, {
          channel,
        });
      }
      return adapter;
    },
    has(channel) {
      return adapters.has(channel);
    },
  };
}
