import React from "react";
import { CloudSun } from "lucide-react";
import { formatTemperature, WeatherUnit } from "../services/communityPreferences";
import { WeatherInfo } from "../services/v11Bridge";

export function HomeWeather({ weather, unit }: { weather: WeatherInfo | null; unit: WeatherUnit }) {
  if (!weather?.ok) return null;
  const temperature = formatTemperature(weather.temperature, weather.units, unit);
  if (!temperature) return null;
  return <span data-testid="home-weather" title={[weather.condition,
    weather.humidity != null ? `Humidity ${weather.humidity}%` : ""].filter(Boolean).join(" · ")}>
    <CloudSun aria-hidden="true"/>{temperature} · {weather.city}
    {weather.condition && <span className="weather-condition"> · {weather.condition}</span>}
  </span>;
}
