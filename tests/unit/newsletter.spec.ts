import { expect, test } from '@playwright/test';

import de from '@/messages/de.json';
import en from '@/messages/en.json';
import {
  NEWSLETTER_TOPICS,
  highlightedTopic,
  isNewsletterTopic,
  promptBody,
  shouldShowNewsletterPrompt,
  subscribedTopics,
  topicToggleBody,
  type NewsletterPromptContext,
} from '@/lib/newsletter';

const ctx = (o: Partial<NewsletterPromptContext> = {}): NewsletterPromptContext => ({
  status: { promptPending: true, emailVerified: true },
  pathname: '/dashboard',
  isAuthenticated: true,
  isPairedDevice: false,
  selfHosted: false,
  legalPending: false,
  closed: false,
  ...o,
});

test.describe('newsletter: topics', () => {
  test('three topics in a fixed order', () => {
    expect([...NEWSLETTER_TOPICS]).toEqual(['releases', 'tips', 'seasonal']);
    expect(isNewsletterTopic('tips')).toBe(true);
    expect(isNewsletterTopic('all')).toBe(false);
    expect(isNewsletterTopic(undefined)).toBe(false);
  });

  test('every topic and source has a label in both languages', () => {
    for (const topic of NEWSLETTER_TOPICS) {
      expect(de.newsletter.topics[topic].label).toBeTruthy();
      expect(en.newsletter.topics[topic].label).toBeTruthy();
      expect(de.newsletter.topics[topic].hint).toBeTruthy();
      expect(en.newsletter.topics[topic].hint).toBeTruthy();
    }
    expect(Object.keys(en.newsletter.sources).sort()).toEqual(Object.keys(de.newsletter.sources).sort());
    expect(Object.keys(de.newsletter.sources).sort()).toEqual(
      ['prompt', 'registration', 'settings', 'unsubscribe_link', 'website'],
    );
    expect(Object.keys(en.newsletter.prompt).sort()).toEqual(Object.keys(de.newsletter.prompt).sort());
    expect(Object.keys(en.privacy.unsubscribe).sort()).toEqual(Object.keys(de.privacy.unsubscribe).sort());
    expect(de.admin.retention.category.newsletter).toBe('Newsletter');
    expect(en.admin.retention.category.newsletter).toBe('Newsletter');
  });

  test('labels match the owner decision', () => {
    expect(de.newsletter.topics.releases.label).toBe('Neue Funktionen & Releases');
    expect(de.newsletter.topics.tips.label).toBe('Tipps & Ratgeber');
    expect(de.newsletter.topics.seasonal.label).toBe('Saison-Erinnerungen');
  });
});

test.describe('newsletter: settings card payload', () => {
  test('one toggle changes exactly one topic, source settings', () => {
    expect(topicToggleBody('tips', true)).toEqual({ topics: { tips: true }, source: 'settings' });
    expect(topicToggleBody('seasonal', false)).toEqual({ topics: { seasonal: false }, source: 'settings' });
  });
});

test.describe('newsletter: one-time prompt', () => {
  test('save sends every topic explicitly, source prompt', () => {
    expect(promptBody(['seasonal', 'releases'])).toEqual({
      topics: { releases: true, tips: false, seasonal: true },
      source: 'prompt',
    });
  });

  test('nothing ticked is nothing to save', () => {
    expect(promptBody([])).toBeNull();
  });

  test('shows on the dashboard when the API says it is pending', () => {
    expect(shouldShowNewsletterPrompt(ctx())).toBe(true);
    expect(shouldShowNewsletterPrompt(ctx({ pathname: '/en/dashboard' }))).toBe(true);
  });

  test('never when not pending, unverified, unknown or already answered', () => {
    expect(shouldShowNewsletterPrompt(ctx({ status: { promptPending: false, emailVerified: true } }))).toBe(false);
    expect(shouldShowNewsletterPrompt(ctx({ status: { promptPending: true, emailVerified: false } }))).toBe(false);
    expect(shouldShowNewsletterPrompt(ctx({ status: undefined }))).toBe(false);
    expect(shouldShowNewsletterPrompt(ctx({ closed: true }))).toBe(false);
  });

  test('never on till/device screens, helper pages or outside the dashboard', () => {
    for (const pathname of [
      '/device/pos',
      '/en/device/station',
      '/device/display',
      '/devices/verify',
      '/s/sommerfest/manage',
      '/s/manage/abc',
      '/beleg/xyz',
      '/report/abc',
      '/settings',
      '/events/1',
      '/login',
    ]) {
      expect(shouldShowNewsletterPrompt(ctx({ pathname })), pathname).toBe(false);
    }
    expect(shouldShowNewsletterPrompt(ctx({ isPairedDevice: true }))).toBe(false);
  });

  test('never without an account login, before pending legal texts or self-hosted', () => {
    expect(shouldShowNewsletterPrompt(ctx({ isAuthenticated: false }))).toBe(false);
    expect(shouldShowNewsletterPrompt(ctx({ legalPending: true }))).toBe(false);
    expect(shouldShowNewsletterPrompt(ctx({ selfHosted: true }))).toBe(false);
  });
});

test.describe('newsletter: unsubscribe page', () => {
  const sub = {
    kind: 'account' as const,
    topics: [
      { topic: 'releases' as const, subscribed: true },
      { topic: 'tips' as const, subscribed: false },
      { topic: 'seasonal' as const, subscribed: true },
    ],
  };

  test('lists only subscribed topics as actions', () => {
    expect(subscribedTopics(sub)).toEqual(['releases', 'seasonal']);
    expect(subscribedTopics(null)).toEqual([]);
  });

  test('highlights the topic from the link only when still subscribed', () => {
    expect(highlightedTopic('seasonal', sub)).toBe('seasonal');
    expect(highlightedTopic('tips', sub)).toBeNull();
    expect(highlightedTopic('bogus', sub)).toBeNull();
    expect(highlightedTopic(null, sub)).toBeNull();
  });
});
