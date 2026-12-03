import { expect, test, type Locator } from '@playwright/test';

const profile = {
  id: 'perfil-qa',
  name: 'Mariana de Almeida e Costa SobrenomeCompostoExcepcionalmenteLongo',
  email: 'perfil@example.test',
  role: 'ALUNO',
};

function contrastRatio(text: Locator) {
  return text.evaluate(element => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d')!;

    function paint(color: string) {
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
    }

    function luminance() {
      const [red, green, blue] = Array.from(context.getImageData(0, 0, 1, 1).data, channel => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    }

    const backgrounds: string[] = [];
    for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
      backgrounds.unshift(getComputedStyle(ancestor).backgroundColor);
    }
    paint('#fff');
    for (const background of backgrounds) paint(background);
    const background = luminance();
    paint(getComputedStyle(element).color);
    const foreground = luminance();
    return (Math.max(background, foreground) + 0.05) / (Math.min(background, foreground) + 0.05);
  });
}

for (const [theme, label] of [['light', 'claro'], ['dark', 'escuro']] as const) {
  test(`cartão de perfil no tema ${label} tem contraste e abre pelo teclado`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.route('**/auth/me', route => route.fulfill({ json: profile }));
    await page.route('**/users/me', route => route.fulfill({ json: profile }));
    await page.route('**/events?*', route => route.fulfill({
      json: { data: [], meta: { page: 1, pages: 0, total: 0 } },
    }));
    await page.goto('/eventos');

    await expect(page.locator('html')).toHaveAttribute('theme', theme);
    const card = page.getByRole('link', { name: `${profile.name} Aluno` });
    await expect(card).toHaveAccessibleDescription('Abrir perfil em Configurações');
    for (const text of [profile.name, 'Aluno']) {
      const field = card.getByText(text, { exact: true });
      await expect(field).toBeVisible();
      expect(await contrastRatio(field), `Contraste de ${text} no tema ${label}`).toBeGreaterThanOrEqual(4.5);
    }
    const geometry = await card.evaluate(element => {
      const name = element.querySelector('.nome-perfil')!;
      const role = element.querySelector('.cargo-perfil')!;
      const arrow = element.querySelector('.seta-perfil')!;
      return {
        lines: name.getBoundingClientRect().height / parseFloat(getComputedStyle(name).lineHeight),
        insideColumn: name.scrollWidth <= name.clientWidth && name.getBoundingClientRect().right <= arrow.getBoundingClientRect().left,
        roleBelowName: role.getBoundingClientRect().top >= name.getBoundingClientRect().bottom,
      };
    });
    expect(geometry.lines).toBeGreaterThan(1);
    expect(geometry.insideColumn).toBe(true);
    expect(geometry.roleBelowName).toBe(true);

    await card.focus();
    await expect(card).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/configuracoes\/perfil$/);
    await expect(page.getByLabel('Nome completo', { exact: true })).toHaveValue(profile.name);
  });
}
