
// src/widgets/JokeWidget.tsx

/**
 * A simple widget that displays a random joke.
 * In the future, this could fetch jokes from an API.
 */
export function JokeWidget(data?: { joke: string, punchline: string }): HTMLElement {
    const content = document.createElement('div');
    content.className = 'widget-content';

    const jokes = [{
        joke: "Why did the chicken cross the road?",
        punchline: "To get to the other side!"
    
    }];

    const selectedJoke = data || jokes[Math.floor(Math.random() * jokes.length)];

    content.innerHTML = `
        <p>${selectedJoke.joke}</p>
        <p><em>${selectedJoke.punchline}</em></p>
    `;

    return content;
}
