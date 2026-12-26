import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LanguageProvider } from '../../providers/languageProvider';
import { Credits } from './Credits';

// No WebGL here: each model says which version of it is on screen
jest.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div>{children}</div>,
  useFrame: () => {},
}));
jest.mock('../../components/3d/Airplane', () => ({
  Airplane: () => <i data-testid='airplane'>mine</i>,
}));
jest.mock('../../components/3d/OriginalAirplane', () => ({
  OriginalAirplane: () => <i data-testid='airplane'>original</i>,
}));
jest.mock('../../components/3d/Planet', () => ({ Planet: () => <i data-testid='planet'>mine</i> }));
jest.mock('../../components/3d/OriginalPlanet', () => ({ OriginalPlanet: () => <i data-testid='planet'>original</i> }));

// jsdom has no pointer events with a pointerType
const point = (type, node, pointerType) => {
  const event = createEvent[type](node);
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  fireEvent(node, event);
};

const seeAirplane = () => screen.getByRole('button', { name: 'See original: Airplane' });
const seePlanet = () => screen.getByRole('button', { name: 'See original: Planet Earth' });

beforeEach(() => {
  // React warns about the lowercase three.js elements, which are only meant for the Canvas
  jest.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.setItem('take-me.language', 'en');
  render(<LanguageProvider><Credits /></LanguageProvider>);
});

afterEach(() => {
  console.error.mockRestore();
  localStorage.clear();
});

test('pointing at the button shows the original model until the mouse leaves', () => {
  expect(screen.getByTestId('planet')).toHaveTextContent('mine');

  point('pointerOver', seePlanet(), 'mouse');
  expect(screen.getByTestId('planet')).toHaveTextContent('original');
  expect(screen.getByTestId('airplane')).toHaveTextContent('mine');
  expect(seePlanet()).toHaveAttribute('aria-pressed', 'true');

  // A click while hovering doesn't hide it
  fireEvent.click(seePlanet(), { detail: 1 });
  expect(screen.getByTestId('planet')).toHaveTextContent('original');

  point('pointerOut', seePlanet(), 'mouse');
  expect(screen.getByTestId('planet')).toHaveTextContent('mine');
  expect(seePlanet()).toHaveAttribute('aria-pressed', 'false');
});

test('a tap shows the original and another one hides it', () => {
  const tap = (node) => {
    point('pointerOver', node, 'touch');
    point('pointerOut', node, 'touch');
    fireEvent.click(node, { detail: 1 });
  };

  tap(seeAirplane());
  expect(screen.getByTestId('airplane')).toHaveTextContent('original');
  tap(seePlanet());
  expect(screen.getByTestId('airplane')).toHaveTextContent('mine');
  expect(screen.getByTestId('planet')).toHaveTextContent('original');
  tap(seePlanet());
  expect(screen.getByTestId('planet')).toHaveTextContent('mine');
});

test('the keyboard shows the original too, and leaving the button hides it', () => {
  seeAirplane().focus();
  userEvent.keyboard('{enter}');
  expect(seeAirplane()).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByTestId('airplane')).toHaveTextContent('original');

  userEvent.tab();
  expect(screen.getByTestId('airplane')).toHaveTextContent('mine');
});

test('each model says its license and links to its page on Sketchfab', () => {
  expect(screen.getByText('CC BY 4.0')).toBeInTheDocument();
  expect(screen.getByText('CC BY-NC 4.0')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'by mizda3d' })).toHaveAttribute('href', 'https://skfb.ly/o7IGr');
  expect(screen.getByRole('link', { name: 'by BamPistache' })).toHaveAttribute('href', 'https://skfb.ly/6YERJ');
});
