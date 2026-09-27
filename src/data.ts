export interface CodeSnippet {
  title: string;
  language: string;
  code: string;
  description: string;
}

export const csharpScripts: CodeSnippet[] = [
  {
    title: 'UIManager.cs',
    language: 'csharp',
    description: 'Script pour gérer l\'interface utilisateur (HUD) comme demandé : mini-map, odomètre, vitesse, batterie et argent.',
    code: `using UnityEngine;
using TMPro;

public class UIManager : MonoBehaviour
{
    [Header("UI Text Elements")]
    public TextMeshProUGUI currentDistanceText; // Bas gauche
    public TextMeshProUGUI totalOdometerText;   // Bas centre
    public TextMeshProUGUI speedText;           // Bas centre
    public TextMeshProUGUI batteryText;         // Haut centre
    public TextMeshProUGUI moneyText;           // Haut droite

    public void UpdateHUD(float currentKm, float totalKm, float speedKmh, float batteryRemainingKm, int money)
    {
        currentDistanceText.text = $"{currentKm:F2} km";
        totalOdometerText.text = $"{totalKm:F2} km";
        speedText.text = $"{speedKmh:F0} km/h";
        batteryText.text = $"{batteryRemainingKm:F1} km restants";
        moneyText.text = $"{money} $";
    }
}`
  },
  {
    title: 'SoundManager.cs',
    language: 'csharp',
    description: 'Gestionnaire audio pour les événements du jeu : moteur de l\'hoverboard, chutes, achats et recharge.',
    code: `using UnityEngine;

public class SoundManager : MonoBehaviour
{
    public static SoundManager Instance;

    [Header("Audio Sources")]
    public AudioSource hoverboardEngineSource;
    public AudioSource sfxSource;

    [Header("Audio Clips")]
    public AudioClip engineIdleClip;
    public AudioClip engineAccelerateClip;
    public AudioClip fallRagdollClip;
    public AudioClip shopPurchaseClip;
    public AudioClip rechargeStartClip;
    public AudioClip rechargeLoopClip;

    private void Awake()
    {
        if (Instance == null) Instance = this;
        else Destroy(gameObject);
    }

    public void PlayEngineSound(float speedRatio)
    {
        if (!hoverboardEngineSource.isPlaying)
            hoverboardEngineSource.Play();
        
        // Modifie le pitch en fonction de la vitesse (0.0 à 1.0)
        hoverboardEngineSource.pitch = Mathf.Lerp(1.0f, 2.0f, speedRatio);
    }

    public void PlayFallSound() => sfxSource.PlayOneShot(fallRagdollClip);
    public void PlayPurchaseSound() => sfxSource.PlayOneShot(shopPurchaseClip);
    public void PlayRechargeStart() => sfxSource.PlayOneShot(rechargeStartClip);
}`
  },
  {
    title: 'HoverboardEffects.cs',
    language: 'csharp',
    description: 'Script pour gérer les LED, la poussière et la traînée lumineuse de l\'hoverboard.',
    code: `using UnityEngine;

public class HoverboardEffects : MonoBehaviour
{
    [Header("Visual Effects")]
    public Light ledLight;
    public ParticleSystem dustParticles;
    public TrailRenderer speedTrail;

    [Header("Hoverboard Colors")]
    public Color colorDebut = Color.white;
    public Color colorRoulars = Color.blue;
    public Color colorRoulons2 = new Color(0.5f, 0f, 1f); // Violet
    public Color colorRoulis5 = Color.red;

    public void SetHoverboardModel(int modelId)
    {
        switch (modelId)
        {
            case 0: ledLight.color = colorDebut; break;
            case 1: ledLight.color = colorRoulars; break;
            case 2: ledLight.color = colorRoulons2; break;
            case 3: ledLight.color = colorRoulis5; break;
        }
    }

    public void UpdateEffects(float currentSpeed, bool isGrounded)
    {
        // Activer la poussière uniquement au sol avec une certaine vitesse
        var dustEmission = dustParticles.emission;
        dustEmission.enabled = isGrounded && currentSpeed > 5f;

        // Activer la traînée lumineuse à haute vitesse
        speedTrail.emitting = currentSpeed > 20f;
    }
}`
  },
  {
    title: 'WeatherManager.cs',
    language: 'csharp',
    description: 'Système météo dynamique gérant le cycle jour/nuit (rotation du soleil), la pluie (particules et shader) et le brouillard (baisse de visibilité).',
    code: `using UnityEngine;

public class WeatherManager : MonoBehaviour
{
    public enum WeatherType { Clear, Rain, Fog }
    
    [Header("Day/Night Cycle")]
    public Light directionalLight;
    public float dayDurationInMinutes = 24f; // 24 minutes IRL = 1 jour en jeu
    [Range(0, 24)] public float currentTimeOfDay = 12f;
    
    [Header("Weather Settings")]
    public WeatherType currentWeather = WeatherType.Clear;
    public ParticleSystem rainParticles;
    public float weatherChangeInterval = 300f; // 5 minutes
    private float weatherTimer;

    private void Update()
    {
        UpdateDayNightCycle();
        UpdateWeatherSystem();
    }

    private void UpdateDayNightCycle()
    {
        currentTimeOfDay += (Time.deltaTime / (dayDurationInMinutes * 60f)) * 24f;
        if (currentTimeOfDay >= 24f) currentTimeOfDay = 0f;

        // Rotation pour simuler le mouvement du soleil
        float sunRotation = (currentTimeOfDay / 24f) * 360f - 90f;
        directionalLight.transform.localRotation = Quaternion.Euler(sunRotation, -30f, 0f);

        // Ajustement de l'intensité (la nuit est plus sombre)
        float intensityMultiplier = (currentTimeOfDay <= 6f || currentTimeOfDay >= 18f) ? 0.1f : 1.0f;
        directionalLight.intensity = Mathf.Lerp(directionalLight.intensity, intensityMultiplier, Time.deltaTime * 2f);
    }

    private void UpdateWeatherSystem()
    {
        weatherTimer += Time.deltaTime;
        if (weatherTimer >= weatherChangeInterval)
        {
            weatherTimer = 0f;
            ChangeWeather((WeatherType)Random.Range(0, 3));
        }
    }

    public void ChangeWeather(WeatherType newWeather)
    {
        currentWeather = newWeather;
        
        // Brouillard : réduction de la visibilité
        RenderSettings.fog = (currentWeather == WeatherType.Fog);
        RenderSettings.fogDensity = currentWeather == WeatherType.Fog ? 0.05f : 0.005f;

        // Pluie : Particules activées
        if (currentWeather == WeatherType.Rain) rainParticles.Play();
        else rainParticles.Stop();

        // Met à jour la variable globale pour le Shader "WetAsphalt" (routes mouillées)
        Shader.SetGlobalFloat("_Wetness", currentWeather == WeatherType.Rain ? 0.8f : 0.0f);
    }
}`
  },
  {
    title: 'HoverboardWeatherController.cs',
    language: 'csharp',
    description: 'Modifie la physique de l\'hoverboard selon la météo. Par exemple, la pluie réduit l\'adhérence et augmente le glissement (drift).',
    code: `using UnityEngine;

public class HoverboardWeatherController : MonoBehaviour
{
    public WeatherManager weatherManager;
    
    [Header("Base Physics Settings")]
    public float baseGrip = 1.0f;
    public float baseDrag = 2.0f;
    
    [Header("Current Applied Physics")]
    public float currentGrip;
    public float currentDrag;

    private void Update()
    {
        ApplyWeatherEffects();
    }

    private void ApplyWeatherEffects()
    {
        currentGrip = baseGrip;
        currentDrag = baseDrag;

        if (weatherManager.currentWeather == WeatherManager.WeatherType.Rain)
        {
            // Surface glissante sous la pluie, perte d'adhérence
            currentGrip *= 0.6f; 
        }
        else if (weatherManager.currentWeather == WeatherManager.WeatherType.Fog)
        {
            // Densité de l'air augmentée, légère résistance
            currentDrag *= 1.1f;
        }

        // Les valeurs currentGrip et currentDrag peuvent ensuite être envoyées
        // au Rigidbody ou au script de déplacement principal de l'Hoverboard.
    }
}`
  },
  {
    title: 'ChallengeManager.cs',
    language: 'csharp',
    description: 'Système de défis pour le joueur (Vitesse, Distance sans chute, Collectibles). Octroie de l\'argent en récompense lorsqu\'un défi est validé.',
    code: `using UnityEngine;
using System.Collections.Generic;

public class ChallengeManager : MonoBehaviour
{
    public enum ChallengeType { SpeedRecord, NoFallDistance, CollectibleHunt }

    [System.Serializable]
    public class Challenge
    {
        public string name;
        public ChallengeType type;
        public float targetValue;
        public float currentValue;
        public int rewardMoney;
        public bool isCompleted;
    }

    public List<Challenge> activeChallenges = new List<Challenge>();

    private float currentSessionDistanceWithoutFall;

    private void Start()
    {
        // Initialisation de défis exemples
        activeChallenges.Add(new Challenge { name = "Atteindre 40 km/h", type = ChallengeType.SpeedRecord, targetValue = 40f, rewardMoney = 150 });
        activeChallenges.Add(new Challenge { name = "Parcourir 5 km sans tomber", type = ChallengeType.NoFallDistance, targetValue = 5f, rewardMoney = 300 });
        activeChallenges.Add(new Challenge { name = "Trouver 3 batteries cachées", type = ChallengeType.CollectibleHunt, targetValue = 3f, rewardMoney = 200 });
    }

    public void UpdateSpeed(float currentSpeed)
    {
        CheckChallengeProgress(ChallengeType.SpeedRecord, currentSpeed);
    }

    public void AddDistance(float distanceDelta)
    {
        currentSessionDistanceWithoutFall += distanceDelta;
        CheckChallengeProgress(ChallengeType.NoFallDistance, currentSessionDistanceWithoutFall);
    }

    public void OnFall()
    {
        currentSessionDistanceWithoutFall = 0f; // Réinitialise le compteur de distance "sans chute"
    }

    public void OnCollectibleFound()
    {
        CheckChallengeProgress(ChallengeType.CollectibleHunt, 1f, true);
    }

    private void CheckChallengeProgress(ChallengeType type, float value, bool additive = false)
    {
        foreach (var challenge in activeChallenges)
        {
            if (challenge.type == type && !challenge.isCompleted)
            {
                if (additive) challenge.currentValue += value;
                else if (value > challenge.currentValue) challenge.currentValue = value;

                if (challenge.currentValue >= challenge.targetValue)
                {
                    CompleteChallenge(challenge);
                }
            }
        }
    }

    private void CompleteChallenge(Challenge challenge)
    {
        challenge.isCompleted = true;
        Debug.Log($"Défi réussi : {challenge.name} ! Récompense : {challenge.rewardMoney} $");
        
        // Joue un son de succès et ajoute l'argent
        if (SoundManager.Instance != null) SoundManager.Instance.PlayPurchaseSound();
    }
}`
  }
];

export const shaderScripts: CodeSnippet[] = [
  {
    title: 'HoverboardLED.shader',
    language: 'hlsl',
    description: 'Shader simple pour les LED de l\'hoverboard avec effet d\'émission (halo lumineux) pour la nuit.',
    code: `Shader "Custom/HoverboardLED"
{
    Properties
    {
        _MainColor ("LED Color", Color) = (1,1,1,1)
        _EmissionIntensity ("Emission Intensity", Range(0, 10)) = 2.0
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" "Queue"="Geometry" }
        LOD 100

        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows
        #pragma target 3.0

        struct Input
        {
            float4 color : COLOR;
        };

        fixed4 _MainColor;
        half _EmissionIntensity;

        void surf (Input IN, inout SurfaceOutputStandard o)
        {
            o.Albedo = _MainColor.rgb;
            o.Emission = _MainColor.rgb * _EmissionIntensity;
            o.Metallic = 0.0;
            o.Smoothness = 0.5;
        }
        ENDCG
    }
    FallBack "Diffuse"
}`
  },
  {
    title: 'WetAsphalt_Night.shader',
    language: 'hlsl',
    description: 'Shader pour la route (asphalte) avec reflets pour les environnements de nuit et de pluie.',
    code: `Shader "Custom/WetAsphalt"
{
    Properties
    {
        _Color ("Main Color", Color) = (0.2, 0.2, 0.2, 1)
        _MainTex ("Asphalt Texture", 2D) = "white" {}
        _NormalMap ("Normal Map", 2D) = "bump" {}
        _Smoothness ("Base Smoothness", Range(0,1)) = 0.2
        _Wetness ("Wetness (Puddles)", Range(0,1)) = 0.8
        _WetSmoothness ("Wet Smoothness", Range(0,1)) = 0.95
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" }
        LOD 200

        CGPROGRAM
        #pragma surface surf Standard fullforwardshadows
        #pragma target 3.0

        sampler2D _MainTex;
        sampler2D _NormalMap;

        struct Input
        {
            float2 uv_MainTex;
            float2 uv_NormalMap;
        };

        fixed4 _Color;
        half _Smoothness;
        half _Wetness;
        half _WetSmoothness;

        void surf (Input IN, inout SurfaceOutputStandard o)
        {
            fixed4 c = tex2D (_MainTex, IN.uv_MainTex) * _Color;
            
            // L'asphalte mouillé devient plus sombre
            o.Albedo = lerp(c.rgb, c.rgb * 0.3, _Wetness);
            
            o.Normal = UnpackNormal(tex2D(_NormalMap, IN.uv_NormalMap));
            
            // La route devient très réfléchissante (Smoothness) quand elle est mouillée
            o.Smoothness = lerp(_Smoothness, _WetSmoothness, _Wetness);
            o.Metallic = 0.0;
        }
        ENDCG
    }
    FallBack "Diffuse"
}`
  }
];

export const optimizationGuidelines = [
  {
    title: 'LOD (Level of Detail)',
    content: 'Utilisez le composant "LOD Group" d\'Unity pour les maisons, immeubles et arbres. Créez 3 niveaux de détails (LOD0, LOD1, LOD2). LOD0 est le modèle Meshy AI haute définition, LOD2 est un modèle très low-poly (ou un billboard pour les arbres). Cela réduira drastiquement le nombre de triangles à rendre au loin.'
  },
  {
    title: 'Occlusion Culling',
    content: 'Dans une grande ville, beaucoup de bâtiments sont cachés par d\'autres. Allez dans Window > Rendering > Occlusion Culling. Marquez tous vos bâtiments, routes et gros objets statiques comme "Occluder Static" et "Occludee Static", puis bakez la scène. La carte graphique ne dessinera plus ce qui est derrière les immeubles.'
  },
  {
    title: 'Scene Streaming (Addressables)',
    content: 'Pour une très grande ville, ne chargez pas tout d\'un coup. Découpez la ville en quartiers (Prefabs ou sous-scènes). Utilisez le système Addressables d\'Unity pour charger et décharger dynamiquement les quartiers autour du joueur au fur et à mesure de son déplacement. Les vitesses maximales étant de 45 km/h, vous avez le temps de charger les zones en arrière-plan sans freeze.'
  },
  {
    title: 'Optimisation des Textures',
    content: 'Activez le "Mip Mapping" sur toutes vos textures d\'environnement. Utilisez la compression ASTC ou DXT. Pour les néons et les panneaux publicitaires, regroupez-les dans un seul Texture Atlas pour réduire les Draw Calls.'
  },
  {
    title: 'Sons & Audio',
    content: 'Pour la grande ville, passez les sources audio distantes (fontaines, trafic) en "Spatial Blend = 1 (3D)". Activez l\'option "Force To Mono" sur les sons 3D longs pour économiser de la mémoire. Utilisez la compression Vorbis avec une qualité de 70% pour les musiques relaxantes et le bruit électrique continu.'
  }
];
