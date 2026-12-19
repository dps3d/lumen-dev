<script lang="ts">
  import AuthPageLayout from '#lib/components/layouts/AuthPageLayout.svelte';
  import { eventManager } from '#lib/managers/event-manager.svelte.ts';
  import { loginMutation } from '#lib/queries/auth.query.ts';
  import { MutationCancelledError, createMutation, createPreloadedQuery } from '#lib/queries/client.ts';
  import { getPublicConfigQuery } from '#lib/queries/config-public.query.ts';
  import { finishOAuthMutation } from '#lib/queries/oauth.query.ts';
  import { loginWithPasskeyMutation } from '#lib/queries/passkey.query.ts';
  import { getServerConfigQuery } from '#lib/queries/server-info.query.ts';
  import { Route } from '#lib/route.ts';
  import { oauth } from '#lib/utils.ts';
  import { getServerErrorMessage, handleError } from '#lib/utils/handle-error.ts';
  import type { LoginResponseDto } from '@immich/sdk';
  import { Alert, Button, Field, Input, PasswordInput, Stack } from '@immich/ui';
  import { mdiShieldKeyOutline } from '@mdi/js';
  import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
  import { onMount } from 'svelte';
  import { t } from 'svelte-i18n';
  import { goto } from '$app/navigation';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();

  let email = $state('');
  let password = $state('');
  let oauthError = $state('');
  let oauthLoading = $state(true);

  const queries = {
    publicConfig: createPreloadedQuery(getPublicConfigQuery),
    serverConfig: createPreloadedQuery(getServerConfigQuery),
  };

  const publicConfig = $derived(queries.publicConfig.data);
  const serverConfig = $derived(queries.serverConfig.data);

  const ALLOWED_LOGIN_MESSAGE_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'P', 'SPAN', 'A']);
  const DROPPED_LOGIN_MESSAGE_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'IFRAME',
    'OBJECT',
    'EMBED',
    'TEMPLATE',
    'NOSCRIPT',
    'SVG',
    'MATH',
  ]);
  const SAFE_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

  const sanitizeLoginMessageHtml = (raw: string): string => {
    if (typeof DOMParser === 'undefined') {
      return raw.replaceAll(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] || ch);
    }

    const doc = new DOMParser().parseFromString(raw, 'text/html');
    const cleanNode = (node: Node): Node | null => {
      if (node.nodeType === Node.TEXT_NODE) {
        return document.createTextNode(node.textContent ?? '');
      }
      if (node.nodeType !== Node.ELEMENT_NODE) {
        return null;
      }

      const element = node as Element;
      if (DROPPED_LOGIN_MESSAGE_TAGS.has(element.tagName)) {
        return null;
      }
      if (!ALLOWED_LOGIN_MESSAGE_TAGS.has(element.tagName)) {
        const fragment = document.createDocumentFragment();
        for (const child of element.childNodes) {
          const cleaned = cleanNode(child);
          if (cleaned) {
            fragment.append(cleaned);
          }
        }
        return fragment;
      }

      const safeElement = document.createElement(element.tagName.toLowerCase());
      if (element.tagName === 'A') {
        const href = element.getAttribute('href')?.trim();
        if (href) {
          try {
            const parsed = new URL(href, location.origin);
            if (SAFE_LINK_PROTOCOLS.has(parsed.protocol)) {
              safeElement.setAttribute('href', parsed.href);
              safeElement.setAttribute('rel', 'noopener noreferrer');
              safeElement.setAttribute('target', '_blank');
            }
          } catch {
            safeElement.removeAttribute('href');
          }
        }
      }

      for (const child of element.childNodes) {
        const cleaned = cleanNode(child);
        if (cleaned) {
          safeElement.append(cleaned);
        }
      }
      return safeElement;
    };

    const container = document.createElement('div');
    for (const child of doc.body.childNodes) {
      const cleaned = cleanNode(child);
      if (cleaned) {
        container.append(cleaned);
      }
    }
    return container.innerHTML;
  };

  const sanitizedLoginPageMessage = $derived(
    publicConfig.server.loginPageMessage ? sanitizeLoginMessageHtml(publicConfig.server.loginPageMessage) : '',
  );

  const passkeySupported = browserSupportsWebAuthn();
  const passkeyEnabled = $derived(publicConfig.passkey.enabled && passkeySupported);

  const passwordLogin = createMutation(() => ({ ...loginMutation(), onSuccess: (user) => onLogin(user) }));
  const loading = $derived(passwordLogin.isPending || passwordLogin.isSuccess);
  const errorMessage = $derived(
    passwordLogin.error ? getServerErrorMessage(passwordLogin.error) || $t('errors.incorrect_email_or_password') : '',
  );

  const oauthLogin = createMutation(() => ({
    ...finishOAuthMutation(),
    onSuccess: (user) => (user.isOnboarded ? onSuccess(user) : onOnboarding()),
    onError: (error) => {
      oauthError = getServerErrorMessage(error) || $t('errors.unable_to_complete_oauth_login');
      oauthLoading = false;
    },
  }));

  const passkeyLogin = createMutation(() => ({ ...loginWithPasskeyMutation(), onSuccess: (user) => onLogin(user) }));
  const passkeyLoading = $derived(passkeyLogin.isPending || passkeyLogin.isSuccess);
  const passkeyError = $derived(
    passkeyLogin.error && !(passkeyLogin.error instanceof MutationCancelledError)
      ? getServerErrorMessage(passkeyLogin.error) || $t('errors.something_went_wrong')
      : '',
  );

  const onSuccess = async (user: LoginResponseDto) => {
    await goto(data.continueUrl, { refreshAll: true });
    eventManager.emit('AuthLogin', user);
  };

  const onFirstLogin = () => goto(Route.changePassword());
  const onOnboarding = () => goto(Route.onboarding());

  const onLogin = async (user: LoginResponseDto) => {
    if (user.isAdmin && !serverConfig.isOnboarded) {
      await onOnboarding();
      return;
    }

    // change the user password before we onboard them
    if (!user.isAdmin && user.shouldChangePassword && publicConfig.passwordLogin.enabled) {
      await onFirstLogin();
      return;
    }

    // We want to onboard after the first login since their password will change
    // and handleLogin will be called again (relogin). We then do onboarding on that next call.
    if (!user.isOnboarded) {
      await onOnboarding();
      return;
    }

    await onSuccess(user);
  };

  onMount(async () => {
    if (!publicConfig.oauth.enabled) {
      oauthLoading = false;
      return;
    }

    if (oauth.isCallback(location)) {
      oauthLogin.mutate([{ oAuthCallbackDto: { url: location.href } }]);
      return;
    }

    try {
      if (
        (publicConfig.oauth.autoLaunch && !oauth.isAutoLaunchDisabled(location)) ||
        oauth.isAutoLaunchEnabled(location)
      ) {
        await goto(Route.login({ autoLaunch: 0 }), { replaceState: true });
        await oauth.authorize(location);
        return;
      }
    } catch (error) {
      handleError(error, $t('errors.unable_to_connect'));
    }

    oauthLoading = false;
  });

  const handleOAuthLogin = async () => {
    oauthLoading = true;
    oauthError = '';
    const response = await oauth.authorize(location);
    if (!response) {
      oauthLoading = false;
      oauthError = $t('errors.unable_to_login_with_oauth');
    }
  };

  const onsubmit = (event: Event) => {
    event.preventDefault();
    passwordLogin.mutate([{ loginCredentialDto: { email, password } }]);
  };
</script>

{#snippet divider()}
  <div class="my-4 inline-flex w-full items-center justify-center">
    <hr class="my-4 h-px w-3/4 border-0 bg-gray-200 dark:bg-gray-600" />
    <span
      class="absolute inset-s-1/2 -translate-x-1/2 bg-gray-50 px-3 font-medium text-gray-900 uppercase dark:bg-neutral-900 dark:text-white"
    >
      {$t('or')}
    </span>
  </div>
{/snippet}

<AuthPageLayout title={data.meta.title}>
  <Stack gap={4}>
    {#if sanitizedLoginPageMessage}
      <Alert color="primary" class="mb-6">
        <!-- eslint-disable-next-line svelte/no-at-html-tags -->
        {@html sanitizedLoginPageMessage}
      </Alert>
    {/if}

    {#if !oauthLoading && publicConfig.passwordLogin.enabled}
      <form {onsubmit} class="flex flex-col gap-4">
        {#if errorMessage}
          <Alert color="danger" title={errorMessage} closable />
        {/if}

        <Field label={$t('email')} required="indicator">
          <Input id="email" name="email" type="email" autocomplete="email" bind:value={email} />
        </Field>

        <Field label={$t('password')} required="indicator">
          <PasswordInput id="password" bind:value={password} autocomplete="current-password" />
        </Field>

        <Button type="submit" size="large" shape="round" fullWidth {loading} class="mt-6">{$t('to_login')}</Button>
      </form>
    {/if}

    {#if !oauthLoading && passkeyEnabled}
      {#if publicConfig.passwordLogin.enabled}
        {@render divider()}
      {/if}
      {#if passkeyError}
        <Alert color="danger" title={passkeyError} closable />
      {/if}
      <Button
        shape="round"
        leadingIcon={mdiShieldKeyOutline}
        loading={passkeyLoading}
        disabled={loading || passkeyLoading}
        size="large"
        fullWidth
        color={publicConfig.passwordLogin.enabled ? 'secondary' : 'primary'}
        onclick={() => passkeyLogin.mutate()}
      >
        {$t('login_with_passkey')}
      </Button>
    {/if}

    {#if publicConfig.oauth.enabled}
      {#if publicConfig.passwordLogin.enabled || passkeyEnabled}
        {@render divider()}
      {/if}
      {#if oauthError}
        <Alert color="danger" title={oauthError} closable />
      {/if}
      <Button
        shape="round"
        loading={loading || oauthLoading}
        disabled={loading || oauthLoading}
        size="large"
        fullWidth
        color={publicConfig.passwordLogin.enabled ? 'secondary' : 'primary'}
        onclick={handleOAuthLogin}
      >
        {publicConfig.oauth.buttonText}
      </Button>
    {/if}

    {#if !publicConfig.passwordLogin.enabled && !passkeyEnabled && !publicConfig.oauth.enabled}
      <Alert color="warning" title={$t('login_has_been_disabled')} />
    {/if}
  </Stack>
</AuthPageLayout>
