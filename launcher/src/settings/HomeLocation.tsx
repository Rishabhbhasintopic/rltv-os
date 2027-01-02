import React, { useEffect, useRef, useState } from "react";
import { HomeConfig, WeatherLocation, v11Bridge } from "../services/v11Bridge";

export type EditHomeText = (label: string, initial: string, commit: (text: string) => void) => void;

export function HomeLocation({ config, edit, save, focus, tile }: {
  config: HomeConfig;
  edit: EditHomeText;
  save: (patch: Partial<HomeConfig>) => void;
  focus: (id: string) => void;
  tile: string;
}) {
  const [cities, setCities] = useState<WeatherLocation[]>([]);
  const [message, setMessage] = useState("");
  const request = useRef(0);
  useEffect(() => () => { request.current++; }, []);

  const search = async (text: string) => {
    const id = ++request.current;
    const query = text.trim();
    setCities([]);
    if (query.length < 2 || query.length > 100) {
      setMessage("Enter a city name using 2–100 characters.");
      return;
    }
    setMessage("Finding cities…");
    const result = await v11Bridge.findCities(query);
    if (id !== request.current) return;
    if (!result?.ok) {
      setMessage("City search unavailable. Check your connection and select Weather City to retry.");
      return;
    }
    setCities(result.cities);
    setMessage(result.cities.length ? "Press ↓ to choose a location and OK to save." :
      "No cities found. Try another spelling or add a country after a comma.");
  };

  const button = "w-full text-left rounded-xl px-4 py-3 border text-sm tv-spring " + tile;
  return <div className="space-y-2">
    <button type="button" data-focus-id="home-greeting" data-focus-down="home-city" data-focus-up="community-16-1" className={button}
      onClick={() => edit("Greeting Name · Done saves, leave blank to hide", config.greetingName || "", text => {
        const name = text.trim();
        if (Array.from(name).length > 48) {
          setMessage("Use up to 48 characters for your greeting name.");
          return;
        }
        setMessage("");
        save({ greetingName: name });
      })}>
      <strong>Greeting Name</strong> · {config.greetingName || "Add your name"}
    </button>
    <button type="button" data-focus-id="home-city" data-focus-up="home-greeting"
      data-focus-down={cities.length ? "city-result-0" : "display-overscan-0"} className={button}
      onClick={() => {
        request.current++;
        setCities([]);
        setMessage("");
        edit("Weather City · City or city, region", "", search);
      }}>
      <strong>Weather City</strong> · {[config.weatherCity, config.weatherRegion].filter(Boolean).join(", ")}
    </button>
    <div className="text-xs opacity-80">City searches go to Open-Meteo. Location data by GeoNames.</div>
    {message && <div role="status" className="text-sm">{message}</div>}
    {cities.map((city, i) =>
      <button type="button" className={button} key={i} data-focus-id={`city-result-${i}`}
        data-focus-up={i ? `city-result-${i-1}` : "home-city"}
        data-focus-down={i + 1 < cities.length ? `city-result-${i+1}` : "display-overscan-0"}
        onClick={() => {
          focus("home-city");
          setCities([]);
          setMessage("");
          save(city);
        }}>
        {[city.weatherCity, city.weatherRegion].filter(Boolean).join(", ")}
      </button>)}
  </div>;
}
