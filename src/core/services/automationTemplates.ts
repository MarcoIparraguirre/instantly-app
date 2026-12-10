import type {ConnectorTemplate} from './AutomationEngineService';
export function getConnectorTemplates(): ConnectorTemplate[] {
  return [
    {
      id: 'tpl-hubspot',
      provider: 'hubspot',
      name: 'HubSpot CRM Sync',
      category: 'crm',
      description: 'Sincroniza automáticamente leads interesados con contactos de HubSpot CRM API v3.',
      recommendedTrigger: 'lead.interested',
      actionType: 'hubspot_sync',
      defaultAction: {
        type: 'hubspot_sync',
        config: {
          accessToken: '',
          lifecycleStage: 'opportunity'
        }
      },
      fields: [
        {
          key: 'accessToken',
          label: 'HubSpot Private App Token',
          type: 'password',
          placeholder: 'pat-na1-...',
          required: true
        }
      ]
    },
    {
      id: 'tpl-pipedrive',
      provider: 'pipedrive',
      name: 'Pipedrive Deal & Contact Sync',
      category: 'crm',
      description: 'Crea personas y oportunidades en Pipedrive cuando un prospecto responde con interés.',
      recommendedTrigger: 'lead.interested',
      actionType: 'pipedrive_sync',
      defaultAction: {
        type: 'pipedrive_sync',
        config: {
          apiToken: '',
          companyDomain: '',
          createDeal: true,
          dealValue: 2500
        }
      },
      fields: [
        {
          key: 'apiToken',
          label: 'Pipedrive API Token',
          type: 'password',
          placeholder: 'pd-api-token',
          required: true
        },
        {
          key: 'companyDomain',
          label: 'Subdominio Pipedrive',
          type: 'text',
          placeholder: 'miempresa',
          required: false
        }
      ]
    },
    {
      id: 'tpl-slack',
      provider: 'slack',
      name: 'Slack Channel Notification',
      category: 'messaging',
      description: 'Envía alertas en tiempo real a un canal de Slack ante respuestas positivas o pausas de cuenta.',
      recommendedTrigger: 'lead.interested',
      actionType: 'slack_notify',
      defaultAction: {
        type: 'slack_notify',
        config: {
          webhookUrl: '',
          messageTemplate: 'Nuevo lead interesado: {{leadName}} ({{leadEmail}}) - {{companyName}}'
        }
      },
      fields: [
        {
          key: 'webhookUrl',
          label: 'Slack Incoming Webhook URL',
          type: 'url',
          placeholder: 'https://hooks.slack.com/services/...',
          required: true
        }
      ]
    },
    {
      id: 'tpl-whatsapp',
      provider: 'whatsapp',
      name: 'WhatsApp Instant Alert',
      category: 'messaging',
      description: 'Notifica vía WhatsApp Cloud API o Evolution API webhook cuando llega un lead caliente.',
      recommendedTrigger: 'lead.interested',
      actionType: 'whatsapp_notify',
      defaultAction: {
        type: 'whatsapp_notify',
        config: {
          webhookUrl: '',
          to: '',
          phoneNumberId: '',
          accessToken: '',
          messageTemplate: '🔥 Lead interesado en Sendípides: {{leadName}} ({{leadEmail}}) de {{companyName}}'
        }
      },
      fields: [
        {
          key: 'to',
          label: 'Teléfono destino (E.164)',
          type: 'text',
          placeholder: '+5491155551234',
          required: true
        },
        {
          key: 'webhookUrl',
          label: 'Evolution / Gateway Webhook URL (opcional si usas Cloud API)',
          type: 'url',
          placeholder: 'https://evo.tu-dominio.com/message/sendText/instancia',
          required: false
        },
        {
          key: 'accessToken',
          label: 'WhatsApp Cloud API / Gateway Token',
          type: 'password',
          placeholder: 'EAA...',
          required: false
        }
      ]
    },
    {
      id: 'tpl-n8n',
      provider: 'n8n',
      name: 'n8n Workflow Trigger',
      category: 'automation',
      description: 'Dispara flujos de n8n mediante Webhook HTTPS firmado con HMAC-SHA256.',
      recommendedTrigger: 'lead.replied',
      actionType: 'webhook',
      defaultAction: {
        type: 'webhook',
        config: {
          url: '',
          secret: '',
          platform: 'n8n'
        }
      },
      fields: [
        {
          key: 'url',
          label: 'n8n Production Webhook URL',
          type: 'url',
          placeholder: 'https://n8n.tudominio.com/webhook/misender-events',
          required: true
        },
        {
          key: 'secret',
          label: 'HMAC Signing Secret',
          type: 'password',
          placeholder: 'whsec_...',
          required: false
        }
      ]
    },
    {
      id: 'tpl-make',
      provider: 'make',
      name: 'Make (Integromat) Scenario',
      category: 'automation',
      description: 'Conecta eventos de Sendípides con escenarios de Make usando Webhooks firmados.',
      recommendedTrigger: 'lead.interested',
      actionType: 'webhook',
      defaultAction: {
        type: 'webhook',
        config: {
          url: '',
          secret: '',
          platform: 'make'
        }
      },
      fields: [
        {
          key: 'url',
          label: 'Make Custom Webhook URL',
          type: 'url',
          placeholder: 'https://hook.us1.make.com/...',
          required: true
        },
        {
          key: 'secret',
          label: 'HMAC Signing Secret',
          type: 'password',
          placeholder: 'whsec_...',
          required: false
        }
      ]
    },
    {
      id: 'tpl-zapier',
      provider: 'zapier',
      name: 'Zapier Catch Hook',
      category: 'automation',
      description: 'Envía eventos firmados con HMAC-SHA256 hacia Zaps en Zapier.',
      recommendedTrigger: 'lead.replied',
      actionType: 'webhook',
      defaultAction: {
        type: 'webhook',
        config: {
          url: '',
          secret: '',
          platform: 'zapier'
        }
      },
      fields: [
        {
          key: 'url',
          label: 'Zapier Catch Hook URL',
          type: 'url',
          placeholder: 'https://hooks.zapier.com/hooks/catch/...',
          required: true
        },
        {
          key: 'secret',
          label: 'HMAC Signing Secret',
          type: 'password',
          placeholder: 'whsec_...',
          required: false
        }
      ]
    }
  ];
}

